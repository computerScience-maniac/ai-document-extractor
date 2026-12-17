"use client";

import { useRef, useState, type ReactNode } from "react";

import { runChecks, summarize } from "@/lib/invoice/checks";
import { sameValues } from "@/lib/invoice/edit";
import { CORRECTED_LABEL, RESTORE_LABEL, retryLabel } from "@/lib/documents/labels";
import type { DocumentEntry } from "@/lib/documents/state";
import type { Invoice } from "@/lib/invoice/schema";

import { InvoiceForm } from "./InvoiceForm";
import { ExportMenu } from "./ExportMenu";
import { ImagePreview } from "./ImagePreview";
import { PdfPreview } from "./PdfPreview";

/** The document on the left, its extracted fields on the right. */
export function ReviewPanel({
  doc,
  name,
  onRename,
  onChange,
  onRevert,
  onRetry,
}: {
  doc: DocumentEntry;
  /** The document's name as shown everywhere (see documentNames). */
  name: string;
  onRename: (name: string) => void;
  onChange: (invoice: Invoice) => void;
  onRevert: () => void;
  onRetry: () => void;
}) {
  return (
    <section
      aria-label={`Review of ${name}`}
      className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]"
    >
      <div className="lg:sticky lg:top-4 lg:self-start">
        <DocumentPreview doc={doc} />
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        {doc.status === "ready" && doc.invoice ? (
          <>
            <ReviewHeader doc={doc} name={name} invoice={doc.invoice} onRename={onRename} onRevert={onRevert} />
            <InvoiceForm invoice={doc.invoice} onChange={onChange} />
          </>
        ) : doc.status === "failed" ? (
          <Message tone="error" title="This document could not be read">
            <p>{doc.error}</p>
            {doc.canRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="mt-3 rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-neutral-700"
              >
                Try again
              </button>
            )}
          </Message>
        ) : (
          <Message
            tone="neutral"
            title={
              doc.status === "processing"
                ? "Reading the document…"
                : doc.retry
                  ? `The AI is busy. ${retryLabel(doc.retry)}…`
                  : "Waiting for its turn…"
            }
          >
            <p>This usually takes a few seconds.</p>
          </Message>
        )}
      </div>
    </section>
  );
}

function ReviewHeader({
  doc,
  name,
  invoice,
  onRename,
  onRevert,
}: {
  doc: DocumentEntry;
  name: string;
  invoice: Invoice;
  onRename: (name: string) => void;
  onRevert: () => void;
}) {
  const issues = runChecks(invoice);
  const { ok, label } = summarize(issues);
  // Compare values, not objects: typing the original value back counts as
  // no change, and "19.5" equals "19.50".
  const edited = !sameValues(doc.invoice, doc.extracted);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <DocumentTitle name={name} fileName={doc.fileName} renamed={doc.name !== ""} onRename={onRename} />
        <ExportMenu documents={[{ name, fileName: doc.fileName, invoice }]} />
      </div>
      <div
        className={`flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3 ${
          ok ? "bg-emerald-50 text-emerald-800" : "bg-orange-50 text-orange-800"
        }`}
        role="status"
      >
        <div className="flex flex-col">
          <span className="font-semibold">{ok ? `✓ ${label}` : `⚠ ${label}`}</span>
          <span className="text-xs opacity-80">
            {ok
              ? "The amounts add up and the required fields are present."
              : "Fix the highlighted fields; the checks run again as you type."}
          </span>
        </div>
        {edited && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium">{CORRECTED_LABEL}</span>
            <button
              type="button"
              onClick={onRevert}
              className="rounded-md border border-current/30 px-2.5 py-1 text-xs font-medium hover:bg-white/60"
            >
              {RESTORE_LABEL}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The document's name; a click turns it into a box to rename it. Enter or
 * leaving the box saves, Escape cancels, and an empty name goes back to the
 * automatic one.
 */
function DocumentTitle({
  name,
  fileName,
  renamed,
  onRename,
}: {
  name: string;
  fileName: string;
  renamed: boolean;
  onRename: (name: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  /** Set by Escape: the box closing must not save (some browsers blur it on the way out). */
  const cancelled = useRef(false);

  if (draft !== null) {
    const save = () => {
      if (cancelled.current) return;
      // Leaving the automatic name as it was keeps it automatic, so it still
      // follows a corrected supplier or date.
      if (renamed || draft.trim() !== name) onRename(draft);
      setDraft(null);
    };
    return (
      <input
        autoFocus
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") save();
          if (event.key === "Escape") {
            cancelled.current = true;
            setDraft(null);
          }
        }}
        aria-label="Document name"
        placeholder="Leave empty for an automatic name"
        className="min-w-0 flex-1 rounded-md border border-neutral-300 px-2 py-1 text-sm font-semibold text-neutral-900 outline-none focus:border-neutral-500 focus:ring-2 focus:ring-neutral-200"
      />
    );
  }
  return (
    <h2 className="min-w-0">
      <button
        type="button"
        onClick={() => {
          cancelled.current = false;
          setDraft(name);
        }}
        title={`Click to rename. File: ${fileName}`}
        className="group flex max-w-full items-center gap-1.5 rounded px-1 py-0.5 text-left text-sm font-semibold text-neutral-900 hover:bg-neutral-100"
      >
        <span className="truncate">{name}</span>
        <span aria-hidden className="text-xs text-neutral-400 group-hover:text-neutral-700">
          ✎
        </span>
        <span className="sr-only">(rename)</span>
      </button>
    </h2>
  );
}

function DocumentPreview({ doc }: { doc: DocumentEntry }) {
  if (doc.previewKind === "pdf" && doc.file.size > 0) {
    return <PdfPreview file={doc.file} fileName={doc.fileName} />;
  }
  if (!doc.previewUrl) {
    return (
      <div className="flex h-64 items-center justify-center rounded-lg border border-neutral-200 text-sm text-neutral-500">
        No preview available
      </div>
    );
  }
  return <ImagePreview src={doc.previewUrl} fileName={doc.fileName} />;
}

function Message({
  tone,
  title,
  children,
}: {
  tone: "neutral" | "error";
  title: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`rounded-lg px-4 py-4 text-sm ${
        tone === "error" ? "bg-red-50 text-red-800" : "bg-neutral-50 text-neutral-700"
      }`}
      role={tone === "error" ? "alert" : "status"}
    >
      <p className="mb-1 font-semibold">{title}</p>
      {children}
    </div>
  );
}
