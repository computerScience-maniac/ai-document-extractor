/**
 * Reads the five demo samples with the AI and stores the answers in
 * src/lib/sample-answers/answers.json, so "Try a sample" is instant and uses
 * no AI quota (see src/lib/sample-answers/index.ts).
 *
 *   npm run sample-answers
 *
 * An answer is only stored when every field matches the sample's correct
 * values and the checks flag exactly the sample's deliberate mistakes; the
 * previous answer is kept otherwise. Run it again after changing a sample
 * (`npm run samples`), the extraction prompt or the model.
 * Uses five requests from the daily AI quota.
 */
import { readFile, writeFile } from "node:fs/promises";

import { getAI, isAIBusyError } from "@/lib/ai";
import { extractInvoice } from "@/lib/extraction/extract";
import { readDocumentFile } from "@/lib/extraction/file";
import { runChecks } from "@/lib/invoice/checks";
import type { Invoice } from "@/lib/invoice/schema";
import { sha256, type StoredAnswer } from "@/lib/sample-answers";
import { samples } from "@/lib/samples";

import { sampleDocuments } from "./samples/data";
import { compareInvoice, differences } from "./test-set/compare";

const OUTPUT = "src/lib/sample-answers/answers.json";
const BUSY_RETRIES = 2;
const BUSY_WAIT_MS = 30_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const sameSet = (a: string[], b: string[]) => JSON.stringify([...new Set(a)].sort()) === JSON.stringify([...new Set(b)].sort());

async function read(data: Uint8Array): Promise<Invoice> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await extractInvoice(readDocumentFile(data), getAI());
    } catch (err) {
      const cause = (err as { cause?: unknown }).cause ?? err;
      if (!isAIBusyError(cause) || attempt >= BUSY_RETRIES) throw err;
      console.log(`   AI busy, trying again in ${BUSY_WAIT_MS / 1000}s...`);
      await sleep(BUSY_WAIT_MS);
    }
  }
}

async function main() {
  const previous: Record<string, StoredAnswer> = JSON.parse(await readFile(OUTPUT, "utf8"));
  const answers: Record<string, StoredAnswer> = {};
  let kept = 0;

  for (const sample of samples) {
    console.log(sample.id);
    const truth = sampleDocuments.find((doc) => doc.id === sample.id);
    if (!truth) throw new Error(`No correct values for sample ${sample.id} in scripts/samples/data.ts`);
    const data = new Uint8Array(await readFile(`public${sample.url}`));
    const hash = sha256(data);

    let reason: string;
    try {
      const invoice = await read(data);
      const wrong = differences(truth.expected, invoice, compareInvoice(truth.expected, invoice));
      const issues = runChecks(invoice).map((issue) => issue.check);
      if (wrong.length === 0 && sameSet(issues, truth.expectedIssues)) {
        answers[sample.id] = { sha256: hash, invoice };
        console.log("   ✓ stored");
        continue;
      }
      reason = [...wrong, `checks flagged: ${issues.join(", ") || "nothing"}`].join("\n     ");
    } catch (err) {
      reason = err instanceof Error ? err.message : String(err);
    }

    const old = previous[sample.id];
    if (old?.sha256 === hash) {
      answers[sample.id] = old;
      kept++;
      console.log(`   ✗ not stored, previous answer kept:\n     ${reason}`);
    } else {
      console.log(`   ✗ not stored, this sample will be read by the AI:\n     ${reason}`);
    }
  }

  await writeFile(OUTPUT, JSON.stringify(answers, null, 2) + "\n");
  const stored = Object.keys(answers).length;
  console.log(`\n${stored} of ${samples.length} samples have a stored answer${kept ? ` (${kept} kept from before)` : ""}.`);
  if (stored < samples.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
