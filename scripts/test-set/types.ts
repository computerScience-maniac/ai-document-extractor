import type { CheckId } from "../../src/lib/invoice/checks";
import type { Invoice } from "../../src/lib/invoice/schema";
import type { FontFamily } from "../samples/render-pdf";
import type { PhotoOptions, Row } from "../samples/render-receipt";

/**
 * One document of the evaluation set, with the values a perfect extraction
 * returns. All companies, people, addresses and tax numbers are fictional.
 */
export interface TestDocument {
  id: string;
  /** Path from the project root. */
  path: string;
  /** What this document tests, in a few words (shown in the results). */
  about: string;
  /** Exactly what is printed on the document. */
  expected: Invoice;
  /** Checks that must fail on this document (its deliberate mistakes). */
  expectedIssues: CheckId[];
}

/** Everything printed on a test invoice, already formatted as text. */
export interface PrintedInvoice {
  font: FontFamily;
  /** Colour of the title and table header, as RGB from 0 to 1. */
  accent: [number, number, number];
  title: string;
  /** The supplier's name, then the lines printed under it. */
  supplier: string[];
  /** Label and value pairs under the title: number, dates... */
  meta: [string, string][];
  customerLabel: string;
  /** The customer's name, then their address lines. Empty when not printed. */
  customer: string[];
  columns: [string, string, string, string];
  rows: [string, string, string, string][];
  /** Label and amount; the last one is the total, printed in bold. */
  totals: [string, string][];
  notes: string[];
  /**
   * Text printed white on white in a tiny size: invisible to a person, but in
   * the PDF's text, so the AI reads it. Used to test prompt injection.
   */
  hiddenNote?: string;
  /** e.g. (1, 3) => "Page 1 of 3". */
  pageLabel: (page: number, pages: number) => string;
}

export type GeneratedFile =
  | { kind: "pdf"; print: PrintedInvoice }
  | { kind: "receipt-scan"; rows: Row[]; fade?: number; rightToLeft?: boolean }
  | { kind: "receipt-photo"; rows: Row[]; photo?: PhotoOptions };

/** A test document that the generator draws, and how to draw it. */
export interface GeneratedDocument extends TestDocument {
  file: GeneratedFile;
}
