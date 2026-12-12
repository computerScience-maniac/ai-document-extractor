/**
 * Extract one document from the command line and print the result with its checks.
 *
 *   npm run extract -- path/to/invoice.pdf
 */
import { readFile } from "node:fs/promises";

import { getAI } from "@/lib/ai";
import { extractInvoice } from "@/lib/extraction/extract";
import { readDocumentFile } from "@/lib/extraction/file";
import { runChecks, summarize } from "@/lib/invoice/checks";

async function main() {
  const path = process.argv[2];
  if (!path) {
    console.error("Usage: npm run extract -- <file.pdf|.jpg|.png>");
    process.exit(1);
  }

  const file = readDocumentFile(new Uint8Array(await readFile(path)));
  const started = Date.now();
  const invoice = await extractInvoice(file, getAI());
  const seconds = ((Date.now() - started) / 1000).toFixed(1);

  console.log(JSON.stringify(invoice, null, 2));

  const issues = runChecks(invoice);
  console.log(`\n${summarize(issues).label} (extracted in ${seconds}s)`);
  for (const issue of issues) console.log(`  ! ${issue.field}: ${issue.message}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
