import type { DocumentFile } from "@/lib/ai/types";

import { ExtractionError } from "./errors";

export const MAX_FILE_BYTES = 4 * 1024 * 1024; // 4 MB
export const ACCEPTED_EXTENSIONS = ".pdf,.jpg,.jpeg,.png";

/**
 * Checks an uploaded file and works out its real type from its first bytes.
 * The type the browser sends is ignored: it comes from the file name, which
 * can be wrong (e.g. a .png that is really a .webp).
 */
export function readDocumentFile(data: Uint8Array): DocumentFile {
  if (data.length === 0) {
    throw new ExtractionError("This file is empty.", 400);
  }
  if (data.length > MAX_FILE_BYTES) {
    throw new ExtractionError("This file is larger than 4 MB. Please upload a smaller file.", 413);
  }

  const mimeType = detectType(data);
  if (!mimeType) {
    throw new ExtractionError("Only PDF, JPG and PNG files are supported.", 415);
  }
  return { data, mimeType };
}

function detectType(data: Uint8Array): DocumentFile["mimeType"] | null {
  const startsWith = (...bytes: number[]) => bytes.every((byte, i) => data[i] === byte);

  if (startsWith(0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf"; // "%PDF-"
  if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (startsWith(0xff, 0xd8, 0xff)) return "image/jpeg";
  return null;
}
