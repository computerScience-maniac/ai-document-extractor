import { z } from "zod";

/**
 * The shape of one extracted invoice or receipt.
 *
 * Conventions used everywhere in the app:
 * - Text fields that are missing on the document are empty strings ("").
 * - Numbers that are missing are `null` (never 0, which would be a real value).
 * - Dates are ISO strings "YYYY-MM-DD", or "" when missing.
 * - Amounts are plain numbers in the document's currency (no symbols).
 *
 * The descriptions are sent to the AI model with the schema, so they double
 * as extraction instructions for each field.
 */

/** A number, or `null` when the document does not show it. */
const amount = (description: string) => z.number().nullable().describe(description);

export const lineItemSchema = z.object({
  description: z.string().describe("Product or service name as printed."),
  quantity: amount("Quantity as printed; null if no quantity is shown."),
  unitPrice: amount("Price of one unit as printed; null if not shown."),
  lineTotal: amount("Total for this line as printed; negative for discounts."),
});

export const invoiceSchema = z.object({
  documentType: z
    .enum(["invoice", "receipt"])
    .describe("'receipt' for till or card receipts, 'invoice' otherwise."),

  supplierName: z.string().describe("Company or shop that issued the document."),
  supplierAddress: z.string().describe("Supplier's postal address on one line."),
  supplierTaxId: z
    .string()
    .describe("Supplier's VAT number, tax ID or company registration number."),
  customerName: z
    .string()
    .describe(
      "Company or person billed, if shown. Not the cashier or server named on a receipt (e.g. 'TO Malak', 'Served by Jo').",
    ),

  documentNumber: z.string().describe("Invoice or receipt number."),
  issueDate: z.string().describe("Date of issue, formatted YYYY-MM-DD."),
  dueDate: z.string().describe("Payment due date, formatted YYYY-MM-DD."),
  currency: z.string().describe("ISO 4217 currency code, e.g. EUR, USD, GBP."),

  lineItems: z.array(lineItemSchema),

  /**
   * True when line prices already include tax (common on European receipts:
   * "incl. VAT", "TTC"). Then the lines add up to the total, not the subtotal.
   */
  pricesIncludeTax: z
    .boolean()
    .describe(
      "True when the line prices already include tax (e.g. 'incl. VAT', 'TTC', 'tax included').",
    ),
  subtotal: amount("Total before tax as printed; null if not printed."),
  /** Tax rates in percent, e.g. [20] or [5.5, 20]. Empty when not shown. */
  taxRates: z
    .array(z.number().nonnegative())
    .describe(
      "Tax rates in percent, e.g. [20] or [5.5, 20]: the numbers printed as percentages (usually with %). Never a base or tax amount.",
    ),
  /**
   * The amount taxed at 0%, when the document prints a 0% rate with its base.
   * A 0% rate without a base (or with a base of 0) taxes nothing, and the
   * checks then treat the document as having one rate. Older saved documents
   * have no value: it defaults to null.
   */
  zeroRateBase: amount(
    "Amount taxed at 0% (its base), when a 0% rate is printed with a base; null otherwise.",
  ).default(null),
  taxAmount: amount("Total tax amount across all rates; null if not printed."),
  /**
   * Charges added to the total outside the lines and the subtotal: stamp duty
   * (droit de timbre), delivery, tips, deposits. Defaults to null for older
   * saved documents.
   */
  otherCharges: amount(
    "Sum of charges added to the total that are not line items and not tax: stamp duty (droit de timbre), delivery, tip, deposit. Null if none.",
  ).default(null),
  total: amount("Amount to pay, tax included."),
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
    pricesIncludeTax: false,
    subtotal: null,
    taxRates: [],
    zeroRateBase: null,
    taxAmount: null,
    otherCharges: null,
    total: null,
  };
}
