import { getAI } from "@/lib/ai";
import { ExtractionError } from "@/lib/extraction/errors";
import { extractInvoice } from "@/lib/extraction/extract";
import { MAX_FILE_BYTES, readDocumentFile } from "@/lib/extraction/file";
import { limitExtraction } from "@/lib/rate-limit";
import { findSampleAnswer } from "@/lib/sample-answers";

/** Reading a document usually takes a few seconds; leave room for retries. */
export const maxDuration = 60;

/** Multipart encoding adds a little to the file's own size. */
const MAX_REQUEST_BYTES = MAX_FILE_BYTES + 64 * 1024;

/**
 * POST /api/extract with a multipart form containing one `file`.
 * Answers { invoice }, or { error, retryable, dailyLimit } where `error` is
 * meant for the visitor, `retryable` says whether sending the file again may
 * help, and `dailyLimit` is true when no document can be read until tomorrow
 * (this visitor's daily limit, or the demo's daily AI quota, is used up).
 *
 * The demo samples are answered from stored results (see lib/sample-answers).
 * The file is only held in memory for this request: it is never stored.
 */
export async function POST(request: Request) {
  try {
    const length = Number(request.headers.get("content-length") ?? 0);
    if (length > MAX_REQUEST_BYTES) {
      throw new ExtractionError("This file is larger than 4 MB. Please upload a smaller file.", 413);
    }

    const form = await request.formData().catch(() => null);
    const upload = form?.get("file");
    if (!(upload instanceof File)) {
      throw new ExtractionError("No file was received. Please choose the file again.", 400);
    }

    const file = readDocumentFile(new Uint8Array(await upload.arrayBuffer()));

    // The demo samples have stored answers: instant, and not counted.
    const sampleAnswer = findSampleAnswer(file.data);
    if (sampleAnswer) return Response.json({ invoice: sampleAnswer });

    // Counted only for files that will reach the AI: a rejected file costs nothing.
    const limit = await limitExtraction(request.headers);
    if (!limit.ok) {
      return Response.json(
        { error: limit.message, retryable: limit.retryable, dailyLimit: !limit.retryable },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
      );
    }

    const invoice = await extractInvoice(file, getAI());
    return Response.json({ invoice });
  } catch (err) {
    if (err instanceof ExtractionError) {
      return Response.json(
        // A 429 from reading means the AI's daily quota is used up (see extract.ts).
        { error: err.message, retryable: err.retryable, dailyLimit: err.status === 429 },
        { status: err.status },
      );
    }
    console.error("[api/extract] unexpected error:", err);
    return Response.json(
      {
        error: "Something went wrong while reading this document. Please try again.",
        retryable: true,
      },
      { status: 500 },
    );
  }
}
