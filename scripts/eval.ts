/**
 * Evaluates extraction on the test set: reads every document with the AI,
 * exactly as the app does, compares the result with the correct values, and
 * reports accuracy per field. Also checks that the automatic checks catch
 * every deliberate mistake, and raise no false alarm on correct documents.
 *
 *   npm run eval                       all documents
 *   npm run eval -- --only id1,id2     some documents (results are not saved)
 *
 * Writes test-set/results.md (summary) and test-set/results.json (details).
 * Each document is one AI request: a full run uses 22 from the daily quota.
 */
import { readFile, writeFile } from "node:fs/promises";

import { getAI, isAIBusyError, isAIQuotaError } from "@/lib/ai";
import { extractInvoice } from "@/lib/extraction/extract";
import { readDocumentFile } from "@/lib/extraction/file";
import { runChecks, type CheckId } from "@/lib/invoice/checks";
import type { Invoice } from "@/lib/invoice/schema";

import { compareInvoice, differences, FIELDS, type Comparison, type Field } from "./test-set/compare";
import { testSet } from "./test-set/index";
import type { TestDocument } from "./test-set/types";

/** When the AI is busy, wait and try the document again, this many times. */
const BUSY_RETRIES = 2;
const BUSY_WAIT_MS = 30_000;

interface Result {
  doc: TestDocument;
  seconds: number;
  /** Why the document could not be read at all. */
  error?: string;
  extracted?: Invoice;
  comparison?: Comparison;
  differences?: string[];
  /** Checks that failed on the extraction. */
  issues?: CheckId[];
}

/** Every model is out of daily quota: no further document can be read today. */
class QuotaUsedUp extends Error {}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function evaluate(doc: TestDocument): Promise<Result> {
  const file = readDocumentFile(new Uint8Array(await readFile(doc.path)));
  for (let attempt = 0; ; attempt++) {
    const started = Date.now();
    try {
      const extracted = await extractInvoice(file, getAI());
      const seconds = (Date.now() - started) / 1000;
      const comparison = compareInvoice(doc.expected, extracted);
      return {
        doc,
        seconds,
        extracted,
        comparison,
        differences: differences(doc.expected, extracted, comparison),
        issues: runChecks(extracted).map((issue) => issue.check),
      };
    } catch (err) {
      const seconds = (Date.now() - started) / 1000;
      const cause = (err as { cause?: unknown }).cause ?? err;
      if (isAIQuotaError(cause)) throw new QuotaUsedUp();
      if (isAIBusyError(cause) && attempt < BUSY_RETRIES) {
        console.log(`   AI busy, trying again in ${BUSY_WAIT_MS / 1000}s...`);
        await sleep(BUSY_WAIT_MS);
        continue;
      }
      return { doc, seconds, error: err instanceof Error ? err.message : String(err) };
    }
  }
}

// --- Report --------------------------------------------------------------------------

const FIELD_LABELS: Record<Field, string> = {
  documentType: "Document type (invoice / receipt)",
  supplierName: "Supplier name",
  supplierAddress: "Supplier address",
  supplierTaxId: "Supplier tax ID",
  customerName: "Customer name",
  documentNumber: "Invoice / receipt number",
  issueDate: "Issue date",
  dueDate: "Due date",
  currency: "Currency",
  pricesIncludeTax: "Prices include tax",
  subtotal: "Subtotal",
  taxRates: "Tax rates",
  zeroRateBase: "Base at 0%",
  taxAmount: "Tax amount",
  otherCharges: "Other charges",
  total: "Total",
  lineItems: "All line items exactly right",
};

const percent = (part: number, whole: number) => (whole === 0 ? "–" : `${((100 * part) / whole).toFixed(1)}%`);
const sameSet = (a: string[], b: string[]) => JSON.stringify([...new Set(a)].sort()) === JSON.stringify([...new Set(b)].sort());

function report(results: Result[], date: string): string {
  const read = results.filter((r) => r.comparison);
  const failed = results.filter((r) => r.error);
  const fieldsRight = (r: Result) => FIELDS.filter((f) => r.comparison!.correct[f]).length;
  const allFieldChecks = read.length * FIELDS.length;
  const allFieldsRight = read.reduce((n, r) => n + fieldsRight(r), 0);
  const cellsRight = read.reduce((n, r) => n + r.comparison!.cells.correct, 0);
  const cells = read.reduce((n, r) => n + r.comparison!.cells.total, 0);

  const withMistakes = read.filter((r) => r.doc.expectedIssues.length > 0);
  const caught = withMistakes.filter((r) => r.doc.expectedIssues.every((check) => r.issues!.includes(check)));
  const clean = read.filter((r) => r.doc.expectedIssues.length === 0);
  const falseAlarms = clean.filter((r) => r.issues!.length > 0);
  const seconds = read.map((r) => r.seconds).sort((a, b) => a - b);
  const median = seconds.length ? seconds[Math.floor(seconds.length / 2)] : 0;

  const lines = [
    "# Evaluation results",
    "",
    `Run on ${date} with \`npm run eval\`: ${results.length} documents, each read once by the AI, exactly as in the app.`,
    "Text is compared ignoring case, spaces and punctuation; amounts must match to the cent; a field that is not on",
    "the document must come back empty (an invented value counts as wrong).",
    "",
    "## Summary",
    "",
    `| | |`,
    `|---|---|`,
    `| Documents read | ${read.length} of ${results.length} |`,
    `| Fields right | ${allFieldsRight} of ${allFieldChecks} (${percent(allFieldsRight, allFieldChecks)}) |`,
    `| Line item cells right (description, quantity, unit price, total) | ${cellsRight} of ${cells} (${percent(cellsRight, cells)}) |`,
    `| Documents with every field right | ${read.filter((r) => fieldsRight(r) === FIELDS.length).length} of ${read.length} |`,
    `| Deliberate mistakes caught by the checks | ${caught.length} of ${withMistakes.length} documents |`,
    `| False alarms on correct documents | ${falseAlarms.length} of ${clean.length} documents |`,
    `| Median time per document | ${median.toFixed(1)} s |`,
    "",
    "## Accuracy per field",
    "",
    "| Field | Right | Accuracy |",
    "|---|---|---|",
    ...FIELDS.map((field) => {
      const right = read.filter((r) => r.comparison!.correct[field]).length;
      return `| ${FIELD_LABELS[field]} | ${right} / ${read.length} | ${percent(right, read.length)} |`;
    }),
    "",
    "## Per document",
    "",
    "| Document | What it tests | Fields right | Checks | Time |",
    "|---|---|---|---|---|",
    ...results.map((r) => {
      if (r.error) return `| ${r.doc.id} | ${r.doc.about} | not read: ${r.error} | | ${r.seconds.toFixed(1)} s |`;
      const expectedChecks = r.doc.expectedIssues;
      const checks =
        expectedChecks.length > 0
          ? expectedChecks.every((c) => r.issues!.includes(c))
            ? `✓ caught: ${expectedChecks.join(", ")}`
            : `✗ missed: ${expectedChecks.filter((c) => !r.issues!.includes(c)).join(", ")}`
          : r.issues!.length === 0
            ? "✓ all passed"
            : `⚠ flagged: ${r.issues!.join(", ")}`;
      const extra = expectedChecks.length > 0 && !sameSet(r.issues!, expectedChecks) ? ` (also: ${r.issues!.filter((c) => !expectedChecks.includes(c)).join(", ")})` : "";
      return `| ${r.doc.id} | ${r.doc.about} | ${fieldsRight(r)} / ${FIELDS.length} | ${checks}${extra} | ${r.seconds.toFixed(1)} s |`;
    }),
  ];

  const mistakes = read.filter((r) => r.differences!.length > 0);
  if (mistakes.length > 0) {
    lines.push("", "## Differences", "");
    for (const r of mistakes) {
      lines.push(`**${r.doc.id}**`, "", ...r.differences!.map((d) => `- ${d}`), "");
    }
  }
  if (failed.length > 0) {
    lines.push("", `${failed.length} document(s) could not be read; their fields are not counted above.`);
  }
  return lines.join("\n").trimEnd() + "\n";
}

// --- Main -------------------------------------------------------------------------------

async function main() {
  const onlyIndex = process.argv.indexOf("--only");
  const only = onlyIndex === -1 ? null : process.argv[onlyIndex + 1]?.split(",");
  const docs = only ? testSet.filter((d) => only.includes(d.id)) : testSet;
  if (docs.length === 0) throw new Error(`No document matches: ${only?.join(", ")}`);

  const results: Result[] = [];
  for (const [i, doc] of docs.entries()) {
    console.log(`[${i + 1}/${docs.length}] ${doc.id}`);
    let result: Result;
    try {
      result = await evaluate(doc);
    } catch (err) {
      if (!(err instanceof QuotaUsedUp)) throw err;
      // Keep what was read so far: mark the rest as not read and still write the report.
      console.log("   ✗ The AI's daily quota is used up: the remaining documents are not read.");
      for (const rest of docs.slice(i)) {
        results.push({ doc: rest, seconds: 0, error: "AI daily quota used up" });
      }
      break;
    }
    results.push(result);
    if (result.error) console.log(`   ✗ not read: ${result.error}`);
    else {
      const right = FIELDS.filter((f) => result.comparison!.correct[f]).length;
      console.log(`   ${right}/${FIELDS.length} fields right, ${result.seconds.toFixed(1)}s`);
      for (const difference of result.differences!) console.log(`   - ${difference}`);
    }
  }

  const markdown = report(results, new Date().toISOString().slice(0, 10));
  console.log("\n" + markdown);
  if (only) {
    console.log("(Partial run: results not saved.)");
    return;
  }
  await writeFile("test-set/results.md", markdown);
  await writeFile(
    "test-set/results.json",
    JSON.stringify(
      results.map(({ doc, seconds, error, extracted, comparison, issues }) => ({
        id: doc.id,
        seconds,
        error,
        correct: comparison?.correct,
        cells: comparison?.cells,
        expectedIssues: doc.expectedIssues,
        issues,
        extracted,
      })),
      null,
      2,
    ) + "\n",
  );
  console.log("Saved test-set/results.md and test-set/results.json");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
