"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist";

import { loadPdfJs } from "@/lib/documents/pdfjs";

/**
 * Shows a PDF as plain page images fitted to the panel's width, with page
 * navigation, instead of the browser's PDF viewer and its toolbar.
 */
export function PdfPreview({ file, fileName }: { file: Blob; fileName: string }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  const [pageNumber, setPageNumber] = useState(1);
  const [width, setWidth] = useState(0);
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Open the file.
  useEffect(() => {
    let cancelled = false;
    let loadingTask: PDFDocumentLoadingTask | null = null;

    (async () => {
      try {
        const { pdfjs, worker } = await loadPdfJs();
        const data = new Uint8Array(await file.arrayBuffer());
        if (cancelled) return;
        loadingTask = pdfjs.getDocument({ data, worker });
        const opened = await loadingTask.promise;
        if (!cancelled) setPdf(opened);
      } catch (err) {
        if (cancelled) return;
        console.warn("[preview] could not open the PDF:", err);
        setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      // Frees the memory the document uses in the worker (the worker stays).
      void loadingTask?.destroy();
    };
  }, [file]);

  // Follow the panel's width, so the page always fits it exactly.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  // Draw the current page.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!pdf || !canvas || width === 0) return;
    let cancelled = false;
    let task: RenderTask | null = null;

    (async () => {
      const page = await pdf.getPage(pageNumber);
      if (cancelled) return;
      const scale = width / page.getViewport({ scale: 1 }).width;
      // Draw at the screen's real pixel density, so text stays sharp.
      const pixelRatio = window.devicePixelRatio || 1;
      const viewport = page.getViewport({ scale: scale * pixelRatio });

      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${Math.floor(viewport.height / pixelRatio)}px`;

      task = page.render({ canvas, viewport });
      // A newer page or size cancels this drawing; that is expected.
      await task.promise.catch(() => {});
    })().catch((err) => {
      // Switching to another document stops the drawing; that is expected.
      if (!cancelled) console.warn("[preview] could not draw the page:", err);
    });

    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [pdf, pageNumber, width]);

  const pageCount = pdf?.numPages ?? 0;

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={frameRef}
        // Wide screens: a scrolling box beside the fields, focusable so it can be
        // scrolled with the keyboard. Phones: the page at full width and no
        // scrolling inside, so a vertical swipe scrolls the page.
        tabIndex={0}
        role="region"
        aria-label={`Preview of ${fileName}`}
        className="rounded-lg border border-neutral-200 bg-neutral-50 lg:max-h-[80vh] lg:overflow-auto"
      >
        {failed ? (
          <p className="flex h-64 items-center justify-center text-sm text-neutral-500">
            No preview available for this PDF
          </p>
        ) : (
          <>
            {!pdf && (
              <p className="flex h-64 items-center justify-center text-sm text-neutral-500">
                Loading preview…
              </p>
            )}
            <canvas
              ref={canvasRef}
              role="img"
              aria-label={`Page ${pageNumber} of ${fileName}`}
              className={pdf ? "block bg-white" : "hidden"}
            />
          </>
        )}
      </div>

      {pageCount > 1 && (
        <nav className="flex items-center justify-center gap-3 text-sm" aria-label="Pages">
          <PageButton
            label="Previous page"
            disabled={pageNumber === 1}
            onClick={() => setPageNumber(pageNumber - 1)}
          >
            ‹
          </PageButton>
          <span className="tabular-nums text-neutral-600">
            Page {pageNumber} of {pageCount}
          </span>
          <PageButton
            label="Next page"
            disabled={pageNumber === pageCount}
            onClick={() => setPageNumber(pageNumber + 1)}
          >
            ›
          </PageButton>
        </nav>
      )}
    </div>
  );
}

function PageButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="rounded-md border border-neutral-300 px-2.5 py-0.5 text-base leading-6 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}
