import type { FieldPath, Issue } from "./checks";
import type { Invoice, LineItem } from "./schema";

/**
 * Helpers for the review screen, where a person corrects the extracted values.
 */

/**
 * Reads a number typed by the reviewer, in either common style:
 * "1,234.50" or "1.234,50", "12,5", "-3", "20%".
 *
 * Returns null for an empty box (the value is missing) and undefined when
 * the text is not a number, so the field can be flagged instead of saved.
 * Badly grouped digits ("1,2,3") and numbers too large to hold are not numbers.
 */
export function parseNumberInput(text: string): number | null | undefined {
  const value = text
    .trim()
    .replace(/[\s  ']/g, "") // spaces and apostrophes used as thousands separators
    .replace(/^−/, "-") // typographic minus sign
    .replace(/%$/, "");
  if (value === "") return null;

  const decimal = decimalSeparator(value);
  const thousands = decimal === "," ? "." : decimal === "." ? "," : value.includes(",") ? "," : ".";
  const cut = decimal ? value.lastIndexOf(decimal) : value.length;
  const integer = ungroup(value.slice(0, cut), thousands);
  if (integer === undefined) return undefined;

  const plain = decimal ? `${integer}.${value.slice(cut + 1)}` : integer;
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(plain)) return undefined;
  const number = Number(plain);
  return Number.isFinite(number) ? number : undefined;
}

/**
 * Which character separates the decimals, or null for a whole number.
 * With both "," and ".", the last one does ("1.234,50", "1,234.50").
 * A single comma is decimal unless exactly 3 digits follow ("12,5" but "1,234");
 * a single dot is always decimal ("1.234" is 1.234); repeated ones group thousands.
 */
function decimalSeparator(value: string): "," | "." | null {
  const lastComma = value.lastIndexOf(",");
  const lastDot = value.lastIndexOf(".");
  if (lastComma !== -1 && lastDot !== -1) return lastComma > lastDot ? "," : ".";
  if (lastComma !== -1) {
    const parts = value.split(",");
    return parts.length === 2 && parts[1].length !== 3 ? "," : null;
  }
  if (lastDot !== -1) return value.split(".").length === 2 ? "." : null;
  return null;
}

/**
 * Removes thousands separators, if they are where they belong: groups of 3
 * ("1,234,567") or the Indian lakh style ("1,09,362"). Undefined otherwise.
 */
function ungroup(integer: string, separator: string): string | undefined {
  if (!integer.includes(separator)) return integer;
  const s = separator === "." ? "\\." : separator;
  const grouped = new RegExp(`^-?(\\d{1,3}(${s}\\d{3})+|\\d{1,2}(${s}\\d{2})*${s}\\d{3})$`);
  return grouped.test(integer) ? integer.split(separator).join("") : undefined;
}

/** Shows a number in an input box, with at least `minDecimals` decimals. */
export function formatNumberInput(value: number | null, minDecimals = 0): string {
  if (value === null) return "";
  return value.toLocaleString("en-US", {
    minimumFractionDigits: minDecimals,
    maximumFractionDigits: 6,
    useGrouping: false,
  });
}

/**
 * Tax rates are edited one box per rate, each read with parseNumberInput, so
 * "5,5" and "5.5" are both 5.5 and no separator between rates is guessed.
 * A box can be empty while the reviewer types; empty boxes are not saved.
 */
export function ratesFromBoxes(boxes: (number | null)[]): number[] {
  return boxes.filter((rate): rate is number => rate !== null);
}

/**
 * Reads one tax rate box. Like parseNumberInput, except that spaces between
 * digits are refused instead of read as thousands separators: no rate needs
 * them, and "5.5 20" typed in one box must not become 5.52.
 */
export function parseRateInput(text: string): number | null | undefined {
  if (/\d[\s\u00a0\u202f']+\d/.test(text)) return undefined;
  return parseNumberInput(text);
}

/** For each box, the index of its rate in the saved list (null for an empty box). */
export function rateIndexes(boxes: (number | null)[]): (number | null)[] {
  let next = 0;
  return boxes.map((rate) => (rate === null ? null : next++));
}

/** "5.5, 20": how rates are shown in the exports. */
export function formatTaxRates(rates: number[]): string {
  return rates.map((rate) => formatNumberInput(rate)).join(", ");
}

/**
 * True when two invoices hold the same values: numbers compare as numbers
 * (19.5 and 19.50 are equal) and text ignores spaces at either end.
 * Used to show "Restore the AI's reading" only when something really changed.
 */
export function sameValues(a: unknown, b: unknown): boolean {
  if (typeof a === "string" && typeof b === "string") return a.trim() === b.trim();
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => sameValues(item, b[i]));
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every((key) =>
      sameValues((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    );
  }
  return a === b;
}

/** Groups issues by the field they are shown next to. */
export function issuesByField(issues: Issue[]): Map<FieldPath, Issue[]> {
  const map = new Map<FieldPath, Issue[]>();
  for (const issue of issues) {
    map.set(issue.field, [...(map.get(issue.field) ?? []), issue]);
  }
  return map;
}

export function emptyLineItem(): LineItem {
  return { description: "", quantity: null, unitPrice: null, lineTotal: null };
}

export function updateLineItem(invoice: Invoice, index: number, change: Partial<LineItem>): Invoice {
  return {
    ...invoice,
    lineItems: invoice.lineItems.map((line, i) => (i === index ? { ...line, ...change } : line)),
  };
}

export function addLineItem(invoice: Invoice): Invoice {
  return { ...invoice, lineItems: [...invoice.lineItems, emptyLineItem()] };
}

export function removeLineItem(invoice: Invoice, index: number): Invoice {
  return { ...invoice, lineItems: invoice.lineItems.filter((_, i) => i !== index) };
}
