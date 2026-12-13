"use client";

import { useReducer, useRef, useState } from "react";

import { checkFile, requestExtraction, UploadError } from "@/lib/documents/api";
import { TaskQueue } from "@/lib/documents/queue";
import {
  createEntry,
  documentsReducer,
  initialDocumentsState,
  type DocumentEntry,
} from "@/lib/documents/state";
import type { Sample } from "@/lib/samples";

import { DocumentList } from "./DocumentList";
import { ReviewPanel } from "./ReviewPanel";
import { UploadPanel } from "./UploadPanel";

/** How many documents are read at the same time. */
const PARALLEL_EXTRACTIONS = 2;

/**
 * The whole tool: add documents, watch them being read, review the fields.
 * Files stay in the browser until they are sent, one request each, to be read.
 */
export function Extractor() {
  const [state, dispatch] = useReducer(documentsReducer, initialDocumentsState);
  const [queue] = useState(() => new TaskQueue(PARALLEL_EXTRACTIONS));
  /** Documents removed while waiting in the queue are not sent. */
  const removedIds = useRef(new Set<string>());

  function extract(doc: DocumentEntry) {
    queue.add(async () => {
      if (removedIds.current.has(doc.id)) return;
      dispatch({ type: "started", id: doc.id });
      try {
        const invoice = await requestExtraction(doc.file, doc.fileName);
        dispatch({ type: "succeeded", id: doc.id, invoice });
      } catch (err) {
        const error =
          err instanceof UploadError
            ? err
            : new UploadError("Something went wrong. Please try again.", true);
        dispatch({ type: "failed", id: doc.id, error: error.message, canRetry: error.canRetry });
      }
    });
  }

  function addFiles(files: File[]) {
    const documents = files.map((file) =>
      createEntry({
        file,
        fileName: file.name,
        previewUrl: URL.createObjectURL(file),
        error: checkFile(file),
      }),
    );
    dispatch({ type: "added", documents });
    documents.filter((doc) => doc.status === "waiting").forEach(extract);
  }

  async function addSample(sample: Sample) {
    try {
      const response = await fetch(sample.url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      addFiles([new File([blob], sample.fileName, { type: blob.type })]);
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

  function remove(id: string) {
    const doc = state.documents.find((d) => d.id === id);
    if (doc?.previewUrl) URL.revokeObjectURL(doc.previewUrl);
    removedIds.current.add(id);
    dispatch({ type: "removed", id });
  }

  function retry(doc: DocumentEntry) {
    dispatch({ type: "retried", id: doc.id });
    extract(doc);
  }

  const selected = state.documents.find((doc) => doc.id === state.selectedId);

  return (
    <div className="flex flex-col gap-8">
      <UploadPanel onFiles={addFiles} onSample={addSample} />

      {state.documents.length > 0 && (
        <DocumentList
          documents={state.documents}
          selectedId={state.selectedId}
          onSelect={(id) => dispatch({ type: "selected", id })}
          onRemove={remove}
        />
      )}

      {selected && (
        <ReviewPanel
          // A fresh panel per document, so no typed text carries over.
          key={selected.id}
          doc={selected}
          onChange={(invoice) => dispatch({ type: "edited", id: selected.id, invoice })}
          onRevert={() => dispatch({ type: "reverted", id: selected.id })}
          onRetry={() => retry(selected)}
        />
      )}
    </div>
  );
}
