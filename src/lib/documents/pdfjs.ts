/**
 * Loads PDF.js (Mozilla's PDF renderer) in the browser, only when the first
 * PDF is shown, so visitors who only upload photos never download it.
 */

type PdfJs = typeof import("pdfjs-dist");

let loading: Promise<PdfJs> | null = null;

export function loadPdfJs(): Promise<PdfJs> {
  loading ??= import("pdfjs-dist")
    .then((pdfjs) => {
      // PDF.js reads files in a background worker, so a large PDF
      // never freezes the page.
      pdfjs.GlobalWorkerOptions.workerPort = new Worker(
        new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url),
        { type: "module" },
      );
      return pdfjs;
    })
    .catch((err) => {
      loading = null; // let the next preview try again
      throw err;
    });
  return loading;
}
