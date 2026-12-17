"use client";

import { CORRECTED_LABEL } from "@/lib/documents/labels";
import type { DocumentEntry } from "@/lib/documents/state";
import { sameValues } from "@/lib/invoice/edit";

import { StatusBadge } from "./StatusBadge";

/** One card per document; the selected one is shown in the review screen. */
export function DocumentList({
  documents,
  names,
  selectedId,
  onSelect,
  onRemove,
}: {
  documents: DocumentEntry[];
  /** Each document's name, by id (see documentNames). */
  names: Map<string, string>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Your documents">
      {documents.map((doc) => {
        const selected = doc.id === selectedId;
        const name = names.get(doc.id) ?? doc.fileName;
        const corrected = doc.status === "ready" && !sameValues(doc.invoice, doc.extracted);
        return (
          <li
            key={doc.id}
            className={`flex items-center rounded-lg border transition ${
              selected ? "border-neutral-900 bg-neutral-50" : "border-neutral-200 hover:border-neutral-400"
            }`}
          >
            <button
              type="button"
              onClick={() => onSelect(doc.id)}
              aria-current={selected}
              className="flex flex-col items-start gap-1 py-2 pl-3 pr-1 text-left"
            >
              <span className="max-w-56 truncate text-sm font-medium text-neutral-900" title={doc.fileName}>
                {name}
              </span>
              <span className="flex flex-wrap items-center gap-1.5">
                <StatusBadge doc={doc} />
                {corrected && <span className="text-xs text-neutral-500">{CORRECTED_LABEL}</span>}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onRemove(doc.id)}
              className="mr-1 self-start rounded p-1 text-xs text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
              aria-label={`Remove ${name}`}
              title="Remove"
            >
              ✕
            </button>
          </li>
        );
      })}
    </ul>
  );
}
