import { z } from "zod";

/**
 * The shape of one extracted invoice or receipt.
 *
 * Conventions used everywhere in the app:
 * - Text fields that are missing on the document are empty strings ("").
 * - Numbers that are missing are `null` (never 0, which would be a real value).
 * - Dates are ISO strings "YYYY-MM-DD", or "" when missing.
 * - Amounts are plain numbers in the document's currency (no symbols).
 */

/** A number, or `null` when the document does not show it. */
const amount = z.number().finite().nullable();

export const lineItemSchema = z.object({
  description: z.string(),
  quantity: amount,
  unitPrice: amount,
  lineTotal: amount,
});

export const invoiceSchema = z.object({
  documentType: z.enum(["invoice", "receipt"]),

  supplierName: z.string(),
  supplierAddress: z.string(),
  supplierTaxId: z.string(),
  customerName: z.string(),

  documentNumber: z.string(),
  issueDate: z.string(),
  dueDate: z.string(),
  /** ISO 4217 code, e.g. "EUR", "USD". */
  currency: z.string(),

  lineItems: z.array(lineItemSchema),

  /** Total before tax. */
  subtotal: amount,
  /** Tax rates in percent, e.g. [20] or [5.5, 20]. Empty when not shown. */
  taxRates: z.array(z.number().finite().nonnegative()),
  /** Total tax amount across all rates. */
  taxAmount: amount,
  /** Amount to pay, tax included. */
  total: amount,
});

export type LineItem = z.infer<typeof lineItemSchema>;
export type Invoice = z.infer<typeof invoiceSchema>;

/** A blank document, used as a starting point and in tests. */
export function emptyInvoice(): Invoice {
  return {
    documentType: "invoice",
    supplierName: "",
    supplierAddress: "",
    supplierTaxId: "",
    customerName: "",
    documentNumber: "",
    issueDate: "",
    dueDate: "",
    currency: "",
    lineItems: [],
    subtotal: null,
    taxRates: [],
    taxAmount: null,
    total: null,
  };
}
