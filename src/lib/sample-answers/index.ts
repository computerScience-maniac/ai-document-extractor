import { createHash } from "node:crypto";
import type { z } from "zod";

import { invoiceSchema, type Invoice } from "@/lib/invoice/schema";

import stored from "./answers.json";

/**
 * Stored answers for the five demo samples (see src/lib/samples.ts).
 *
 * Each one is what the AI returned when it read that sample, saved by
 * `npm run sample-answers` after checking that every field is right. The
 * server recognises a sample by the SHA-256 hash of its bytes and returns the
 * stored answer: instantly, without an AI request, without counting towards
 * the visitor's limits, and even when the AI's daily quota is used up.
 *
 * Any other file, including a sample that was edited, is read by the AI.
 */
export interface StoredAnswer {
  /** SHA-256 of the sample file, as hex. */
  sha256: string;
  invoice: z.input<typeof invoiceSchema>;
}

/** Sample id => stored answer. Validated when first used. */
let answers: Map<string, Invoice> | null = null;

function answersByHash(): Map<string, Invoice> {
  answers ??= new Map(
    Object.values(stored as Record<string, StoredAnswer>).map((answer) => [
      answer.sha256,
      invoiceSchema.parse(answer.invoice),
    ]),
  );
  return answers;
}

export function sha256(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/** The stored answer for a demo sample, or null for any other file. */
export function findSampleAnswer(data: Uint8Array): Invoice | null {
  const invoice = answersByHash().get(sha256(data));
  return invoice ? structuredClone(invoice) : null;
}
