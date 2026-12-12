import type { Invoice, LineItem } from "./schema";

/**
 * Automatic checks on an extracted document.
 *
 * Every check is a plain function: same input, same output, no AI involved.
 * They run after extraction and again on every edit in the review screen.
 * A check only runs when the values it needs are present; missing values
 * are reported once, by the "required fields" check, not by every check.
 */

/**
 * Largest difference between two amounts that we still treat as equal.
 * Documents round each line and each tax amount, so a few cents of
 * difference is normal and should not be shown as an error.
 */
export const AMOUNT_TOLERANCE = 0.05;

/** Where an issue is shown: a top-level field or one cell of a line item. */
export type FieldPath =
  | Exclude<keyof Invoice, "lineItems">
  | `lineItems.${number}.${keyof LineItem}`;

export type CheckId =
  | "required-field"
  | "line-math"
  | "lines-sum"
  | "total-math"
  | "invalid-date"
  | "due-before-issue";

export interface Issue {
  check: CheckId;
  field: FieldPath;
  /** One short sentence for the person reviewing the document. */
  message: string;
}

export function runChecks(invoice: Invoice): Issue[] {
  return [
    ...checkRequiredFields(invoice),
    ...checkDates(invoice),
    ...checkLineMath(invoice),
    ...checkLinesSum(invoice),
    ...checkTotalMath(invoice),
  ];
}

/** "All checks passed" or "2 issues to review". */
export function summarize(issues: Issue[]): { ok: boolean; label: string } {
  if (issues.length === 0) return { ok: true, label: "All checks passed" };
  const noun = issues.length === 1 ? "issue" : "issues";
  return { ok: false, label: `${issues.length} ${noun} to review` };
}

// --- Individual checks -------------------------------------------------------

export function checkRequiredFields(invoice: Invoice): Issue[] {
  const issues: Issue[] = [];
  if (invoice.supplierName.trim() === "") {
    issues.push(required("supplierName", "Supplier name is missing."));
  }
  if (invoice.issueDate.trim() === "") {
    issues.push(required("issueDate", "Issue date is missing."));
  }
  if (invoice.total === null) {
    issues.push(required("total", "Total is missing."));
  }
  return issues;
}

export function checkDates(invoice: Invoice): Issue[] {
  const issues: Issue[] = [];
  const issue = invoice.issueDate.trim();
  const due = invoice.dueDate.trim();

  if (issue !== "" && !isValidDate(issue)) {
    issues.push({
      check: "invalid-date",
      field: "issueDate",
      message: `"${issue}" is not a valid date (expected YYYY-MM-DD).`,
    });
  }
  if (due !== "" && !isValidDate(due)) {
    issues.push({
      check: "invalid-date",
      field: "dueDate",
      message: `"${due}" is not a valid date (expected YYYY-MM-DD).`,
    });
  }
  // ISO dates compare correctly as strings.
  if (isValidDate(issue) && isValidDate(due) && due < issue) {
    issues.push({
      check: "due-before-issue",
      field: "dueDate",
      message: `Due date ${due} is before the issue date ${issue}.`,
    });
  }
  return issues;
}

/** Quantity × unit price = line total, for each line. */
export function checkLineMath(invoice: Invoice): Issue[] {
  const issues: Issue[] = [];
  invoice.lineItems.forEach((line, index) => {
    const { quantity, unitPrice, lineTotal } = line;
    if (quantity === null || unitPrice === null || lineTotal === null) return;

    const expected = quantity * unitPrice;
    if (!amountsMatch(expected, lineTotal)) {
      issues.push({
        check: "line-math",
        field: `lineItems.${index}.lineTotal`,
        message: `${formatNumber(quantity)} × ${formatAmount(unitPrice)} = ${formatAmount(expected)}, but the line total says ${formatAmount(lineTotal)}.`,
      });
    }
  });
  return issues;
}

/**
 * The line totals add up to the subtotal, or to the total when the line
 * prices already include tax (typical of European receipts).
 */
export function checkLinesSum(invoice: Invoice): Issue[] {
  const { lineItems } = invoice;
  const field = invoice.pricesIncludeTax ? "total" : "subtotal";
  const target = invoice[field];
  if (target === null || lineItems.length === 0) return [];
  // If a line has no total we cannot know the real sum, so we don't guess.
  if (lineItems.some((line) => line.lineTotal === null)) return [];

  const sum = lineItems.reduce((total, line) => total + (line.lineTotal ?? 0), 0);
  if (amountsMatch(sum, target)) return [];

  return [
    {
      check: "lines-sum",
      field,
      message: `Line items add up to ${formatAmount(sum)}, but the ${field} says ${formatAmount(target)}.`,
    },
  ];
}

/** Subtotal + tax = total. */
export function checkTotalMath(invoice: Invoice): Issue[] {
  const { subtotal, taxAmount, total } = invoice;
  if (subtotal === null || total === null) return [];

  const expected = subtotal + (taxAmount ?? 0);
  if (amountsMatch(expected, total)) return [];

  const message =
    taxAmount === null
      ? `Subtotal is ${formatAmount(subtotal)} and no tax is shown, but the total says ${formatAmount(total)}.`
      : `Subtotal ${formatAmount(subtotal)} + tax ${formatAmount(taxAmount)} = ${formatAmount(expected)}, but the total says ${formatAmount(total)}.`;

  return [{ check: "total-math", field: "total", message }];
}

// --- Helpers -----------------------------------------------------------------

export function amountsMatch(a: number, b: number): boolean {
  // The tiny extra margin absorbs floating-point noise (0.1 + 0.2 ≠ 0.3).
  return Math.abs(a - b) <= AMOUNT_TOLERANCE + 1e-9;
}

/** True for a real calendar date written as YYYY-MM-DD (rejects 2026-02-30). */
export function isValidDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function required(field: FieldPath, message: string): Issue {
  return { check: "required-field", field, message };
}

const amountFormat = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatAmount(value: number): string {
  return amountFormat.format(value);
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)));
}
