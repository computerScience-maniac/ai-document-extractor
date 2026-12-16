"use client";

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";

import { csvStyleFor } from "@/lib/export/csv";
import { buildExport, downloadFile, toJson, type ExportFormat } from "@/lib/export/files";
import type { ExportDocument } from "@/lib/export/table";

const OPTIONS: { format: ExportFormat; label: string; hint: string }[] = [
  { format: "xlsx", label: "Excel (.xlsx)", hint: "Two sheets: invoices and line items" },
  { format: "csv-invoices", label: "CSV: invoices", hint: "One row per document" },
  { format: "csv-lines", label: "CSV: line items", hint: "One row per line" },
];

/**
 * A small "Export" menu: Excel, the two CSV files, or JSON to the clipboard.
 * Exports the values as they are now, including the reviewer's corrections.
 *
 * Works like a standard menu from the keyboard: opening it focuses the first
 * choice, the arrow keys move, Enter picks, Escape or Tab closes it.
 */
export function ExportMenu({
  documents,
  label = "Export",
  className = "",
}: {
  documents: ExportDocument[];
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<"ok" | "failed" | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemsRef = useRef<HTMLDivElement>(null);

  const items = () => [...(itemsRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];

  /** Closes the menu and gives focus back to its button, so it isn't lost. */
  function close() {
    setOpen(false);
    buttonRef.current?.focus();
  }

  useEffect(() => {
    if (open) items()[0]?.focus();
  }, [open]);

  function onMenuKey(event: ReactKeyboardEvent) {
    const list = items();
    const current = list.indexOf(document.activeElement as HTMLElement);
    const moveTo = (index: number) => {
      event.preventDefault();
      list[(index + list.length) % list.length]?.focus();
    };
    if (event.key === "ArrowDown") moveTo(current + 1);
    else if (event.key === "ArrowUp") moveTo(current - 1);
    else if (event.key === "Home") moveTo(0);
    else if (event.key === "End") moveTo(list.length - 1);
    else if (event.key === "Tab") setOpen(false);
  }

  // Close on a click elsewhere or on Escape.
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // The "Copied" confirmation fades after a moment.
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 2500);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copyJson() {
    try {
      await navigator.clipboard.writeText(toJson(documents));
      setCopied("ok");
    } catch {
      setCopied("failed");
    }
    close();
  }

  return (
    <div ref={menuRef} className={`relative ${className}`}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-neutral-700"
      >
        {label} ▾
      </button>

      {open && (
        <div
          ref={itemsRef}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
          className="absolute right-0 z-10 mt-1 flex w-64 flex-col rounded-lg border border-neutral-200 bg-white p-1 shadow-lg"
        >
          {OPTIONS.map((option) => (
            <button
              key={option.format}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                // The CSV follows the visitor's own number format, as their Excel does.
                downloadFile(buildExport(documents, option.format, { csvStyle: csvStyleFor(navigator.language) }));
                close();
              }}
              className="flex flex-col items-start rounded-md px-3 py-2 text-left hover:bg-neutral-100"
            >
              <span className="text-sm font-medium text-neutral-900">{option.label}</span>
              <span className="text-xs text-neutral-500">{option.hint}</span>
            </button>
          ))}
          <div className="my-1 border-t border-neutral-200" />
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={copyJson}
            className="flex flex-col items-start rounded-md px-3 py-2 text-left hover:bg-neutral-100"
          >
            <span className="text-sm font-medium text-neutral-900">Copy as JSON</span>
            <span className="text-xs text-neutral-500">For developers, with the check results</span>
          </button>
        </div>
      )}

      {copied && (
        <span role="status" className="absolute right-0 top-full mt-1 whitespace-nowrap text-xs text-neutral-600">
          {copied === "ok" ? "✓ JSON copied to the clipboard" : "Could not copy: your browser blocked the clipboard."}
        </span>
      )}
    </div>
  );
}
