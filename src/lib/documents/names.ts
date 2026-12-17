import type { Invoice } from "@/lib/invoice/schema";

/**
 * The name a document is shown and exported under.
 *
 * A file name that says nothing ("image.jpg", "IMG_20261214_0932.jpg", a
 * random code) is replaced by "Supplier – date" once the document is read.
 * A name the reviewer typed always wins; an empty one goes back to automatic.
 */

/** Words that say what kind of file it is, not which document. */
const GENERIC_WORDS = new Set([
  "image", "img", "photo", "pic", "picture", "scan", "scanned", "scanner", "document", "doc", "file",
  "untitled", "screenshot", "screen", "shot", "capture", "whatsapp", "dsc", "dcim", "pxl", "mvimg",
  "camera", "cam", "download", "copy", "new", "receipt", "invoice", "bill", "page", "pdf", "jpg",
  "jpeg", "png", "fichier", "facture", "recu", "reçu", "ticket", "numerisation", "numérisation",
  "sans", "titre", "at", "from", "edited", "final",
]);

/**
 * True when the file name tells which document it is ("Atlas December.pdf"),
 * false for camera, scanner and messaging names and for random codes.
 */
export function isMeaningfulFileName(fileName: string): boolean {
  const base = fileName.replace(/\.[^.]+$/, "");
  // Words are runs of letters: digits, dates and separators carry no name.
  const words = base.match(/\p{L}+/gu) ?? [];
  return words.some((word) => {
    const lower = word.toLowerCase();
    if (lower.length < 3 || GENERIC_WORDS.has(lower)) return false;
    // A run of letters without a vowel is a code, not a word ("XKQZ", "bcdfg").
    // Scripts without Latin vowels (Arabic, Chinese...) count as words.
    return !(/^[a-z]+$/.test(lower) && !/[aeiouy]/.test(lower));
  });
}

/** "Marché Atlas – 2026-12-14", or null when the supplier is not known. */
export function automaticName(invoice: Invoice): string | null {
  const supplier = invoice.supplierName.trim();
  if (!supplier) return null;
  const date = invoice.issueDate.trim();
  return date ? `${supplier} – ${date}` : supplier;
}

/** What a document is called: the reviewer's name, else an automatic one, else its file name. */
export function documentName(doc: { name: string; fileName: string; invoice: Invoice | null }): string {
  const typed = doc.name.trim();
  if (typed) return typed;
  if (doc.invoice && !isMeaningfulFileName(doc.fileName)) {
    return automaticName(doc.invoice) ?? doc.fileName;
  }
  return doc.fileName;
}

/**
 * Every document's name, made unique with " (2)", " (3)"... so two receipts
 * from the same shop on the same day stay apart in the list and the exports.
 */
export function documentNames(
  docs: { id: string; name: string; fileName: string; invoice: Invoice | null }[],
): Map<string, string> {
  const names = new Map<string, string>();
  const seen = new Map<string, number>();
  for (const doc of docs) {
    const name = documentName(doc);
    const key = name.toLowerCase();
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    names.set(doc.id, count === 1 ? name : `${name} (${count})`);
  }
  return names;
}
