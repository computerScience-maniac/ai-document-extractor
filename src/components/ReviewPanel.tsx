"use client";

import type { ReactNode } from "react";

import { runChecks, summarize } from "@/lib/invoice/checks";
import { sameValues } from "@/lib/invoice/edit";
import type { DocumentEntry } from "@/lib/documents/state";
import type { Invoice } from "@/lib/invoice/schema";

import { InvoiceForm } from "./InvoiceForm";
import { ExportMenu } from "./ExportMenu";
import { ImagePreview } from "./ImagePreview";
import { PdfPreview } from "./PdfPreview";

/** The document on the left, its extracted fields on the right. */
export function ReviewPanel({
  doc,
  onChange,
  onRevert,
  onRetry,
}: {
  doc: DocumentEntry;
  onChange: (invoice: Invoice) => void;
  onRevert: () => void;
  onRetry: () => void;
}) {
  return (
    <section
      aria-label={`Review of ${doc.fileName}`}
      className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]"
    >
      <div className="lg:sticky lg:top-4 lg:self-start">
        <DocumentPreview doc={doc} />
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        {doc.status === "ready" && doc.invoice ? (
          <>
            <ReviewHeader doc={doc} invoice={doc.invoice} onRevert={onRevert} />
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
                  ? `The AI is busy: trying again by itself (${doc.retry.attempt} of ${doc.retry.of})…`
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
  invoice,
  onRevert,
}: {
  doc: DocumentEntry;
  invoice: Invoice;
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
        <h2 className="min-w-0 truncate text-sm font-semibold text-neutral-900" title={doc.fileName}>
          {doc.fileName}
        </h2>
        <ExportMenu documents={[{ fileName: doc.fileName, invoice }]} />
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
          <button
            type="button"
            onClick={onRevert}
            className="rounded-md border border-current/30 px-2.5 py-1 text-xs font-medium hover:bg-white/60"
          >
            Undo my changes
          </button>
        )}
      </div>
    </div>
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
