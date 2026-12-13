import type { DocumentFile } from "@/lib/ai/types";

import { ExtractionError } from "./errors";

export const MAX_FILE_BYTES = 4 * 1024 * 1024; // 4 MB
export const ACCEPTED_EXTENSIONS = ".pdf,.jpg,.jpeg,.png";

export const UNSUPPORTED_TYPE_MESSAGE = "Only PDF, JPG and PNG files are supported.";
/** iPhones save photos as HEIC by default, so it gets its own explanation. */
export const HEIC_MESSAGE =
  "HEIC photos (the iPhone default) are not supported. Please convert the photo to JPG or PNG, or upload a screenshot of it.";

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
    throw new ExtractionError(isHeic(data) ? HEIC_MESSAGE : UNSUPPORTED_TYPE_MESSAGE, 415);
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

/** HEIC/HEIF images start with an "ftyp" box naming one of these brands. */
const HEIC_BRANDS = new Set(["heic", "heix", "heim", "heis", "hevc", "hevx", "hevm", "hevs", "mif1", "msf1"]);

export function isHeic(data: Uint8Array): boolean {
  if (data.length < 12) return false;
  const ascii = (from: number, to: number) => String.fromCharCode(...data.subarray(from, to));
  return ascii(4, 8) === "ftyp" && HEIC_BRANDS.has(ascii(8, 12));
}

/**
 * True for a PDF with an encryption dictionary, which is how PDFs are
 * password-protected. Only used to explain a file the AI could not open:
 * PDFs locked against editing but not reading are still read normally.
 */
export function isEncryptedPdf(file: DocumentFile): boolean {
  if (file.mimeType !== "application/pdf") return false;
  return new TextDecoder("latin1").decode(file.data).includes("/Encrypt");
}
