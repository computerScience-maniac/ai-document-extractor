/**
 * Generates the extra evaluation documents into test-set/documents/, and
 * writes every document's correct values to test-set/expected.json.
 *
 *   npm run test-set
 *
 * Output is deterministic: same code, same files.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { renderRowsPhoto, renderRowsScan } from "../samples/render-receipt";

import { generatedDocuments } from "./documents";
import { testSet } from "./index";
import { renderTestInvoice } from "./render";
import type { GeneratedDocument } from "./types";

async function render(doc: GeneratedDocument): Promise<Uint8Array> {
  switch (doc.file.kind) {
    case "pdf":
      return renderTestInvoice(doc.file.print);
    case "receipt-scan":
      return renderRowsScan(doc.file.rows, { fade: doc.file.fade, rightToLeft: doc.file.rightToLeft });
    case "receipt-photo":
      return renderRowsPhoto(doc.file.rows, doc.id, doc.file.photo);
  }
}

async function main() {
  await mkdir(path.join("test-set", "documents"), { recursive: true });

  for (const doc of generatedDocuments) {
    const bytes = await render(doc);
    await writeFile(doc.path, bytes);
    console.log(`${path.basename(doc.path).padEnd(38)} ${(bytes.length / 1024).toFixed(0).padStart(5)} KB`);
  }

  const expected = testSet.map(({ id, path, about, expectedIssues, expected }) => ({
    id,
    path,
    about,
    expectedIssues,
    expected,
  }));
  await writeFile(path.join("test-set", "expected.json"), JSON.stringify(expected, null, 2) + "\n");
  console.log(`test-set/expected.json: ${expected.length} documents`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
