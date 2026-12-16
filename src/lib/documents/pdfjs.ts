/**
 * Loads PDF.js (Mozilla's PDF renderer) in the browser, only when the first
 * PDF is shown, so visitors who only upload photos never download it.
 */

type PdfJs = typeof import("pdfjs-dist");

export interface PdfReader {
  pdfjs: PdfJs;
  /**
   * One background worker shared by every preview, so a large PDF never
   * freezes the page. We create it ourselves: a worker PDF.js creates is
   * shut down with the document that started it, which broke the next
   * preview when the visitor switched quickly between two PDFs.
   */
  worker: InstanceType<PdfJs["PDFWorker"]>;
}

let loading: Promise<PdfReader> | null = null;

export function loadPdfJs(): Promise<PdfReader> {
  loading ??= import("pdfjs-dist")
    .then((pdfjs) => {
      const port = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), {
        type: "module",
      });
      return { pdfjs, worker: pdfjs.PDFWorker.create({ port }) };
    })
    .catch((err) => {
      loading = null; // let the next preview try again
      throw err;
    });
  return loading;
}
