import { isRetryableStatus } from "@/lib/extraction/errors";
import { ACCEPTED_EXTENSIONS, MAX_FILE_BYTES } from "@/lib/extraction/file";
import type { Invoice } from "@/lib/invoice/schema";

/**
 * The browser side of POST /api/extract.
 */

/** A failure explained in words for the visitor. */
export class UploadError extends Error {
  constructor(
    message: string,
    /**
     * True only for temporary problems (AI busy, timeout, network), where
     * "Try again" can help. False when the file is the problem (not an
     * invoice, too large, wrong type) or the daily quota is used up.
     */
    readonly canRetry: boolean,
  ) {
    super(message);
    this.name = "UploadError";
  }
}

/**
 * Catches files the server would refuse, before uploading them.
 * Returns the reason, or null when the file looks fine.
 * The server checks again: this is only to answer faster.
 */
export function checkFile(file: { name: string; size: number }): string | null {
  const dot = file.name.lastIndexOf(".");
  const extension = dot === -1 ? "" : file.name.slice(dot).toLowerCase();
  if (!ACCEPTED_EXTENSIONS.split(",").includes(extension)) {
    return "Only PDF, JPG and PNG files are supported.";
  }
  if (file.size === 0) return "This file is empty.";
  if (file.size > MAX_FILE_BYTES) {
    return "This file is larger than 4 MB. Please upload a smaller file.";
  }
  return null;
}

export async function requestExtraction(
  file: Blob,
  fileName: string,
  fetchFn: typeof fetch = fetch,
): Promise<Invoice> {
  const form = new FormData();
  form.append("file", file, fileName);

  let response: Response;
  try {
    response = await fetchFn("/api/extract", { method: "POST", body: form });
  } catch {
    throw new UploadError("Could not reach the server. Check your connection and try again.", true);
  }

  // A timeout or a hosting error can answer with an HTML page instead of JSON.
  const body: { invoice?: Invoice; error?: string; retryable?: boolean } | null = await response
    .json()
    .catch(() => null);

  if (response.ok && body?.invoice) return body.invoice;

  // The server says whether a retry can help; for answers that do not come
  // from our API (a hosting error page), the status code tells.
  const canRetry =
    typeof body?.retryable === "boolean" ? body.retryable : isRetryableStatus(response.status);
  if (body?.error) throw new UploadError(body.error, canRetry);
  if (response.status === 413) {
    throw new UploadError("This file is larger than 4 MB. Please upload a smaller file.", false);
  }
  if (response.status === 504) {
    throw new UploadError("Reading this document took too long. Please try again.", true);
  }
  throw new UploadError("Something went wrong while reading this document. Please try again.", true);
}
