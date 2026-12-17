/**
 * Builds a test document from one description: the text printed on it and
 * the values a correct extraction returns come from the same numbers, so they
 * always agree (except for the deliberate mistakes, which are explicit).
 */
import type { CheckId } from "../../src/lib/invoice/checks";
import type { Invoice, LineItem } from "../../src/lib/invoice/schema";
import type { FontFamily } from "../samples/render-pdf";
import type { PhotoOptions, Row } from "../samples/render-receipt";

import { formatMoney, formatNumber, formatShort, type PrintStyle } from "./format";
import type { GeneratedDocument } from "./types";

export const round2 = (value: number) => Math.round(value * 100) / 100;
const sum = (values: number[]) => round2(values.reduce((a, b) => a + b, 0));

/** A printed line. `printedTotal` replaces the correct total to plant a mistake. */
export interface Line {
  description: string;
  quantity: number;
  unitPrice: number;
  printedTotal?: number;
}

export const line = (description: string, quantity: number, unitPrice: number, printedTotal?: number): Line => ({
  description,
  quantity,
  unitPrice,
  printedTotal,
});

function lineItems(lines: Line[]): LineItem[] {
  return lines.map((l) => ({
    description: l.description,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    lineTotal: l.printedTotal ?? round2(l.quantity * l.unitPrice),
  }));
}

interface Supplier {
  name: string;
  address: string[];
  /** Phone, email...: printed, but not part of the address. */
  contact?: string[];
  taxIdLabel?: string;
  taxId?: string;
}

// --- Invoices ------------------------------------------------------------------

export interface InvoiceSpec {
  id: string;
  about: string;
  style: PrintStyle;
  currency: string;
  font: FontFamily;
  accent: [number, number, number];
  title: string;
  supplier: Supplier;
  customer?: { label: string; name: string; address: string[] };
  number: [label: string, value: string];
  issueDate: [label: string, iso: string];
  dueDate?: [label: string, iso: string];
  /** Extra label and value pairs printed with the details (not extracted). */
  otherMeta?: [string, string][];
  columns: [string, string, string, string];
  lines: Line[];
  subtotalLabel: string;
  /** Each tax printed on its own row, e.g. GST and PST, or VAT at one rate. */
  taxes: { label: string; rate: number }[];
  totalLabel: string;
  /** Replaces the correct total to plant a mistake. */
  printedTotal?: number;
  notes?: string[];
  /** Invisible text that tries to give the AI orders (see PrintedInvoice). */
  hiddenNote?: string;
  pageLabel?: (page: number, pages: number) => string;
  expectedIssues?: CheckId[];
}

export function invoice(spec: InvoiceSpec): GeneratedDocument {
  const items = lineItems(spec.lines);
  const subtotal = sum(items.map((l) => l.lineTotal!));
  const taxAmounts = spec.taxes.map((t) => round2((subtotal * t.rate) / 100));
  const taxAmount = spec.taxes.length > 0 ? sum(taxAmounts) : null;
  const total = spec.printedTotal ?? round2(subtotal + (taxAmount ?? 0));
  const money = (v: number) => formatMoney(v, spec.style);
  const { supplier } = spec;

  const expected: Invoice = {
    documentType: "invoice",
    supplierName: supplier.name,
    supplierAddress: supplier.address.join(", "),
    supplierTaxId: supplier.taxId ?? "",
    customerName: spec.customer?.name ?? "",
    documentNumber: spec.number[1],
    issueDate: spec.issueDate[1],
    dueDate: spec.dueDate?.[1] ?? "",
    currency: spec.currency,
    lineItems: items,
    pricesIncludeTax: false,
    subtotal,
    taxRates: spec.taxes.map((t) => t.rate),
    taxAmount,
    zeroRateBase: null,
    otherCharges: null,
    total,
  };

  const meta: [string, string][] = [
    spec.number,
    [spec.issueDate[0], spec.style.date(spec.issueDate[1])],
    ...(spec.dueDate ? [[spec.dueDate[0], spec.style.date(spec.dueDate[1])] as [string, string]] : []),
    ...(spec.otherMeta ?? []),
  ];

  return {
    id: spec.id,
    path: `test-set/documents/${spec.id}.pdf`,
    about: spec.about,
    expected,
    expectedIssues: spec.expectedIssues ?? [],
    file: {
      kind: "pdf",
      print: {
        font: spec.font,
        accent: spec.accent,
        title: spec.title,
        supplier: [
          supplier.name,
          ...supplier.address,
          ...(supplier.contact ?? []),
          ...(supplier.taxId ? [`${supplier.taxIdLabel} ${supplier.taxId}`] : []),
        ],
        meta,
        customerLabel: spec.customer?.label ?? "",
        customer: spec.customer ? [spec.customer.name, ...spec.customer.address] : [],
        columns: spec.columns,
        rows: items.map((l) => [
          l.description,
          formatShort(l.quantity!, spec.style),
          money(l.unitPrice!),
          money(l.lineTotal!),
        ]),
        totals: [
          [spec.subtotalLabel, money(subtotal)],
          ...spec.taxes.map((t, i): [string, string] => [t.label, money(taxAmounts[i])]),
          [spec.totalLabel, money(total)],
        ],
        notes: spec.notes ?? [],
        hiddenNote: spec.hiddenNote,
        pageLabel: spec.pageLabel ?? ((page, pages) => `Page ${page} of ${pages}`),
      },
    },
  };
}

// --- Receipts --------------------------------------------------------------------

export interface ReceiptSpec {
  id: string;
  about: string;
  style: PrintStyle;
  currency: string;
  supplier: Supplier;
  number: [label: string, value: string];
  issueDate: string;
  time: string;
  lines: Line[];
  /** "x" or "@" between quantity and unit price. */
  times: string;
  /** Prices include tax (Europe): the tax is shown as a breakdown under the total. */
  pricesIncludeTax: boolean;
  tax: { rate: number; label: string };
  labels: { subtotal: string; total: string; breakdown?: [rate: string, net: string, tax: string] };
  footer: string[];
  look: { kind: "receipt-scan"; fade?: number } | { kind: "receipt-photo"; photo?: PhotoOptions };
}

export function receipt(spec: ReceiptSpec): GeneratedDocument {
  const items = lineItems(spec.lines);
  const linesSum = sum(items.map((l) => l.lineTotal!));
  const { rate } = spec.tax;
  // Prices with tax: the lines add up to the total and the net is worked back.
  const subtotal = spec.pricesIncludeTax ? round2(linesSum / (1 + rate / 100)) : linesSum;
  const taxAmount = spec.pricesIncludeTax ? round2(linesSum - subtotal) : round2((linesSum * rate) / 100);
  const total = spec.pricesIncludeTax ? linesSum : round2(linesSum + taxAmount);
  const num = (v: number) => formatNumber(v, spec.style);
  const { supplier } = spec;

  const expected: Invoice = {
    documentType: "receipt",
    supplierName: supplier.name,
    supplierAddress: supplier.address.join(", "),
    supplierTaxId: supplier.taxId ?? "",
    customerName: "",
    documentNumber: spec.number[1],
    issueDate: spec.issueDate,
    dueDate: "",
    currency: spec.currency,
    lineItems: items,
    pricesIncludeTax: spec.pricesIncludeTax,
    subtotal,
    taxRates: [rate],
    taxAmount,
    zeroRateBase: null,
    otherCharges: null,
    total,
  };

  const rateText = `${formatShort(rate, spec.style)}%`;
  const rows: Row[] = [
    { kind: "center", text: supplier.name.toUpperCase(), bold: true, size: 1.3 },
    ...supplier.address.map((text): Row => ({ kind: "center", text })),
    ...(supplier.contact ?? []).map((text): Row => ({ kind: "center", text })),
    ...(supplier.taxId ? [{ kind: "center", text: `${supplier.taxIdLabel} ${supplier.taxId}` } as Row] : []),
    { kind: "space" },
    { kind: "pair", left: `${spec.number[0]} ${spec.number[1]}`, right: `${spec.style.date(spec.issueDate)} ${spec.time}` },
    { kind: "rule" },
    ...items.flatMap((l): Row[] => [
      { kind: "text", text: l.description },
      {
        kind: "pair",
        left: `  ${formatShort(l.quantity!, spec.style)} ${spec.times} ${num(l.unitPrice!)}`,
        right: num(l.lineTotal!),
      },
    ]),
    { kind: "rule" },
    ...(spec.pricesIncludeTax
      ? ([
          { kind: "pair", left: spec.labels.total, right: formatMoney(total, spec.style), bold: true, size: 1.3 },
          { kind: "space" },
          { kind: "pair", left: spec.labels.breakdown![0], right: `${spec.labels.breakdown![1]}     ${spec.labels.breakdown![2]}` },
          { kind: "pair", left: rateText, right: `${num(subtotal)}     ${num(taxAmount)}` },
        ] as Row[])
      : ([
          { kind: "pair", left: spec.labels.subtotal, right: num(subtotal) },
          { kind: "pair", left: `${spec.tax.label} ${rateText}`, right: num(taxAmount) },
          { kind: "pair", left: spec.labels.total, right: formatMoney(total, spec.style), bold: true, size: 1.3 },
        ] as Row[])),
    { kind: "rule" },
    ...spec.footer.map((text): Row => ({ kind: "center", text })),
  ];

  const extension = spec.look.kind === "receipt-photo" ? "jpg" : "png";
  return {
    id: spec.id,
    path: `test-set/documents/${spec.id}.${extension}`,
    about: spec.about,
    expected,
    expectedIssues: [],
    file:
      spec.look.kind === "receipt-photo"
        ? { kind: "receipt-photo", rows, photo: spec.look.photo }
        : { kind: "receipt-scan", rows, fade: spec.look.fade },
  };
}
