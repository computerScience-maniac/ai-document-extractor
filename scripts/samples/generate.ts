/**
 * Generates the demo documents into public/samples/.
 *
 *   npm run samples
 *
 * The files are committed, so this only needs to run after changing the data
 * or the layouts. Output is deterministic: same code, same files.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { sampleDocuments } from "./data";
import { renderInvoicePdf } from "./render-pdf";
import { renderReceiptPhoto, renderReceiptScan } from "./render-receipt";

const OUTPUT_DIR = path.join(process.cwd(), "public", "samples");

async function main() {
  await mkdir(OUTPUT_DIR, { recursive: true });

  for (const sample of sampleDocuments) {
    const bytes =
      sample.layout === "receipt-photo"
        ? renderReceiptPhoto(sample)
        : sample.layout === "receipt-scan"
          ? renderReceiptScan(sample)
          : await renderInvoicePdf(sample);

    await writeFile(path.join(OUTPUT_DIR, sample.file), bytes);
    console.log(`${sample.file.padEnd(26)} ${(bytes.length / 1024).toFixed(0).padStart(5)} KB`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
