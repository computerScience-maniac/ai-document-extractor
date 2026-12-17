"use client";

import { createContext, useContext, useEffect, useReducer, useRef, useState, type ReactNode } from "react";

import { checkFile, requestExtraction, UploadError } from "@/lib/documents/api";
import { fileFingerprint } from "@/lib/documents/fingerprint";
import { documentNames } from "@/lib/documents/names";
import { prepareForUpload } from "@/lib/documents/prepare";
import { clearDocuments, loadDocuments, saveChanges } from "@/lib/documents/storage";
import { TaskQueue } from "@/lib/documents/queue";
import {
  createEntry,
  documentsReducer,
  initialDocumentsState,
  type DocumentEntry,
} from "@/lib/documents/state";
import { featuredSample, type Sample } from "@/lib/samples";

import { DocumentList } from "./DocumentList";
import { ExportMenu } from "./ExportMenu";
import { ReviewPanel } from "./ReviewPanel";
import { UploadPanel } from "./UploadPanel";

/** How many documents are read at the same time. */
const PARALLEL_EXTRACTIONS = 2;

/** Tries per document when the AI or the server is busy for a moment. */
const MAX_TRIES = 3;

/** How long to wait before the next automatic try: the server's Retry-After, or a short backoff. */
function retryDelayMs(error: UploadError, triesSoFar: number): number {
  if (error.autoRetryAfterSeconds) return Math.min(error.autoRetryAfterSeconds, 60) * 1000;
  const base = triesSoFar === 1 ? 4_000 : 10_000;
  return base * (0.8 + Math.random() * 0.4); // a little jitter, so documents don't retry in step
}

/**
 * A copy of the file held in memory. A picked file stays linked to the disk,
 * and phones may stop letting the page read it (Android: a file from a cloud
 * drive; Safari: after a while), which would break "Try again" and keeping
 * it in the browser. Null if it cannot be read at all.
 */
async function inMemory(file: File): Promise<File | null> {
  try {
    return new File([await file.arrayBuffer()], file.name, { type: file.type, lastModified: file.lastModified });
  } catch {
    return null;
  }
}

/** Waits, or stops early when the document is removed. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** Lets content shown above the tool (`intro`) start it with the featured sample. */
const TryFeaturedSampleContext = createContext<() => void>(() => {});

export function useTryFeaturedSample(): () => void {
  return useContext(TryFeaturedSampleContext);
}

/**
 * The whole tool: add documents, watch them being read, review the fields.
 * Files stay in the browser until they are sent, one request each, to be read.
 *
 * `intro` is shown above the tool; it can use useTryFeaturedSample().
 */
export function Extractor({ intro }: { intro?: ReactNode }) {
  const [state, dispatch] = useReducer(documentsReducer, initialDocumentsState);
  const [queue] = useState(() => new TaskQueue(PARALLEL_EXTRACTIONS));
  /** A short message about the last files added, e.g. a duplicate. */
  const [notice, setNotice] = useState<string | null>(null);
  /** Shown once, above the list, when no more documents can be read today. */
  const [dailyLimitMessage, setDailyLimitMessage] = useState<string | null>(null);
  const documentsSection = useRef<HTMLDivElement>(null);
  /** Set by "Try a sample invoice": bring the documents into view once they are drawn. */
  const scrollToDocuments = useRef(false);

  /** Documents removed while waiting in the queue are not sent. */
  const removedIds = useRef(new Set<string>());
  /** Requests in flight, so removing a document can cancel its request. */
  const requests = useRef(new Map<string, AbortController>());
  /**
   * Content fingerprint -> document id. Kept outside React state so two
   * quick clicks on the same sample are still seen as one document.
   */
  const known = useRef(new Map<string, string>());

  function extract(doc: DocumentEntry) {
    queue.add(async () => {
      if (removedIds.current.has(doc.id)) return;
      const controller = new AbortController();
      requests.current.set(doc.id, controller);
      try {
        for (let tries = 1; ; tries++) {
          dispatch({ type: "started", id: doc.id });
          try {
            const invoice = await requestExtraction(doc.file, doc.fileName, {
              signal: controller.signal,
            });
            dispatch({ type: "succeeded", id: doc.id, invoice });
            setDailyLimitMessage(null);
            return;
          } catch (err) {
            if (controller.signal.aborted) return; // removed by the visitor
            const error =
              err instanceof UploadError
                ? err
                : new UploadError("Something went wrong. Please try again.", true);
            // Busy for a moment (503, or the per-minute limit): wait and try again by itself.
            if (error.autoRetryAfterSeconds !== null && tries < MAX_TRIES) {
              dispatch({ type: "retrying", id: doc.id, attempt: tries + 1, of: MAX_TRIES });
              await pause(retryDelayMs(error, tries), controller.signal);
              if (controller.signal.aborted) return;
              continue;
            }
            dispatch({ type: "failed", id: doc.id, error: error.message, canRetry: error.canRetry });
            if (error.dailyLimit) setDailyLimitMessage(error.message);
            return;
          }
        }
      } finally {
        requests.current.delete(doc.id);
      }
    });
  }

  // --- Kept in this browser between visits -------------------------------

  /** True once the documents kept from an earlier visit are back in the list. */
  const [loaded, setLoaded] = useState(false);
  /** The list as it was last saved, to save only what changed. */
  const saved = useRef<DocumentEntry[]>([]);
  const restoring = useRef(false);

  useEffect(() => {
    if (restoring.current) return; // once, even when React runs effects twice in development
    restoring.current = true;
    void loadDocuments().then(({ documents, toRead, selectedId }) => {
      const entries = documents.map((doc) => ({ ...doc, previewUrl: URL.createObjectURL(doc.file) }));
      for (const doc of entries) if (doc.fingerprint) known.current.set(doc.fingerprint, doc.id);
      saved.current = entries;
      dispatch({ type: "restored", documents: entries, selectedId });
      // Documents that were being read when the page closed are read again.
      entries.filter((doc) => toRead.includes(doc.id)).forEach(extract);
      setLoaded(true);
    });
    // `extract` only uses refs and the stable dispatch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!loaded) return;
    const before = saved.current;
    saved.current = state.documents;
    void saveChanges(before, state.documents, state.selectedId);
  }, [loaded, state]);

  /**
   * "Clear all": every document and correction, from the page and from this
   * device. The device is cleared first, so once the list is empty on screen,
   * a reload right away cannot bring anything back.
   */
  async function clearAll() {
    if (!window.confirm("Remove all documents and your corrections from this device?")) return;
    for (const doc of state.documents) {
      removedIds.current.add(doc.id);
      requests.current.get(doc.id)?.abort();
    }
    await clearDocuments();
    for (const doc of state.documents) if (doc.previewUrl) URL.revokeObjectURL(doc.previewUrl);
    known.current.clear();
    dispatch({ type: "cleared" });
    setNotice(null);
    setDailyLimitMessage(null);
  }

  /**
   * `prepare: false` sends files exactly as they are: the samples must keep
   * their bytes, which is how the server recognises them.
   */
  async function addFiles(files: File[], { prepare = true } = {}) {
    // Fingerprints of the original files, so a photo added twice is still seen as one.
    const fingerprints = await Promise.all(files.map(fileFingerprint));
    const documents: DocumentEntry[] = [];
    const duplicates: { name: string; id: string }[] = [];

    for (const [i, original] of files.entries()) {
      const fingerprint = fingerprints[i];
      const existingId = known.current.get(fingerprint);
      if (existingId) {
        duplicates.push({ name: original.name, id: existingId });
        continue;
      }
      // One at a time: several full-size camera photos at once can run a phone out of memory.
      const file = await inMemory(prepare ? await prepareForUpload(original) : original);
      const doc = createEntry({
        file: file ?? new Blob(),
        fileName: original.name,
        fingerprint,
        previewUrl: file ? URL.createObjectURL(file) : "",
        error: file ? checkFile(file) : "This file can't be read. Please choose it again.",
      });
      known.current.set(fingerprint, doc.id);
      documents.push(doc);
    }

    dispatch({ type: "added", documents });
    documents.filter((doc) => doc.status === "waiting").forEach(extract);

    if (duplicates.length > 0) {
      // Nothing new: show the document that is already there.
      if (documents.length === 0) dispatch({ type: "selected", id: duplicates[0].id });
      const names = duplicates.map((d) => `"${d.name}"`).join(", ");
      setNotice(
        duplicates.length === 1
          ? `${names} is already in your list, so it was not added again.`
          : `${names} are already in your list, so they were not added again.`,
      );
    } else {
      setNotice(null);
    }
  }

  async function addSample(sample: Sample) {
    try {
      const response = await fetch(sample.url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      await addFiles([new File([blob], sample.fileName, { type: blob.type })], { prepare: false });
    } catch {
      const failed = createEntry({
        file: new Blob(),
        fileName: sample.fileName,
        previewUrl: "",
        error: "Could not load this sample. Please try again.",
      });
      dispatch({ type: "added", documents: [failed] });
    }
  }

  async function tryFeaturedSample() {
    scrollToDocuments.current = true;
    await addSample(featuredSample);
  }

  // Runs after React has drawn the list: on the first sample the list did
  // not exist yet, so scrolling straight away found nothing (seen in Safari).
  useEffect(() => {
    if (!scrollToDocuments.current || !documentsSection.current) return;
    scrollToDocuments.current = false;
    documentsSection.current.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  function remove(id: string) {
    const doc = state.documents.find((d) => d.id === id);
    if (doc?.previewUrl) URL.revokeObjectURL(doc.previewUrl);
    if (doc?.fingerprint) known.current.delete(doc.fingerprint);
    removedIds.current.add(id);
    // Stops a request in progress, which frees its place in the queue.
    requests.current.get(id)?.abort();
    dispatch({ type: "removed", id });
    setNotice(null);
  }

  function retry(doc: DocumentEntry) {
    dispatch({ type: "retried", id: doc.id });
    extract(doc);
  }

  const selected = state.documents.find((doc) => doc.id === state.selectedId);
  /** Every document's name, as shown and exported (unique in the list). */
  const names = documentNames(state.documents);
  const nameOf = (doc: DocumentEntry) => names.get(doc.id) ?? doc.fileName;
  /** Documents that were read, with their current (corrected) values. */
  const ready = state.documents.flatMap((doc) =>
    doc.status === "ready" && doc.invoice
      ? [{ name: nameOf(doc), fileName: doc.fileName, invoice: doc.invoice }]
      : [],
  );

  return (
    <div className="flex flex-col gap-8">
      <TryFeaturedSampleContext value={tryFeaturedSample}>{intro}</TryFeaturedSampleContext>

      <UploadPanel onFiles={addFiles} onSample={addSample} />

      {(state.documents.length > 0 || notice) && (
        <div ref={documentsSection} className="flex scroll-mt-4 flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-neutral-900">Your documents</h2>
            <div className="flex flex-wrap items-center gap-2">
              {state.documents.length > 0 && (
                <button
                  type="button"
                  onClick={() => void clearAll()}
                  className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium text-neutral-700 hover:bg-neutral-100"
                >
                  Clear all
                </button>
              )}
              {ready.length > 0 && (
                <ExportMenu
                  documents={ready}
                  label={ready.length === 1 ? "Export 1 document" : `Export all ${ready.length}`}
                />
              )}
            </div>
          </div>
          {dailyLimitMessage && (
            <div role="alert" className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <p className="font-semibold">Daily limit reached</p>
              <p>{dailyLimitMessage}</p>
              <p className="mt-1 text-xs opacity-80">
                The documents you already read stay here: you can still review and export them.
              </p>
            </div>
          )}
          {notice && (
            <p role="status" className="text-sm text-neutral-600">
              {notice}
            </p>
          )}
          <DocumentList
            documents={state.documents}
            names={names}
            selectedId={state.selectedId}
            onSelect={(id) => dispatch({ type: "selected", id })}
            onRemove={remove}
          />
        </div>
      )}

      {selected && (
        <ReviewPanel
          // A fresh panel per document, so no typed text carries over.
          key={selected.id}
          doc={selected}
          name={nameOf(selected)}
          onRename={(name) => dispatch({ type: "renamed", id: selected.id, name })}
          onChange={(invoice) => dispatch({ type: "edited", id: selected.id, invoice })}
          onRevert={() => dispatch({ type: "reverted", id: selected.id })}
          onRetry={() => retry(selected)}
        />
      )}
    </div>
  );
}
