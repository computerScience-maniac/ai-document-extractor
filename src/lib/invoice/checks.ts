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
  | `lineItems.${number}.${keyof LineItem}`
  | `taxRates.${number}`;

export type CheckId =
  | "required-field"
  | "line-math"
  | "lines-sum"
  | "total-math"
  | "invalid-date"
  | "due-before-issue"
  | "tax-rate-range"
  | "tax-math";

export interface Issue {
  check: CheckId;
  field: FieldPath;
  /** One short sentence for the person reviewing the document. */
  message: string;
  /**
   * "error" for a value that cannot be right (a negative tax rate); left out
   * for warnings, which may be right on an unusual document.
   */
  severity?: "error";
}

export function runChecks(invoice: Invoice): Issue[] {
  return [
    ...checkRequiredFields(invoice),
    ...checkDates(invoice),
    ...checkLineMath(invoice),
    ...checkLinesSum(invoice),
    ...checkTotalMath(invoice),
    ...checkTaxRates(invoice),
    ...checkTaxMath(invoice),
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
    const { unitPrice, lineTotal } = line;
    if (unitPrice === null || lineTotal === null) return;
    // Receipts often print no quantity for a single item: it counts as 1.
    const quantity = line.quantity ?? 1;

    const expected = quantity * unitPrice;
    if (!amountsMatch(expected, lineTotal)) {
      const noQuantity = line.quantity === null ? " (no quantity shown)" : "";
      issues.push({
        check: "line-math",
        field: `lineItems.${index}.lineTotal`,
        message: `${formatNumber(quantity)} × ${formatAmount(unitPrice)} = ${formatAmount(expected)}${noQuantity}, but the line total says ${formatAmount(lineTotal)}.`,
      });
    }
  });
  return issues;
}

/**
 * The line totals add up to:
 * - the total, when the line prices already include tax (typical of
 *   European receipts);
 * - otherwise the subtotal;
 * - and without a subtotal, the total minus the tax amount (if any), so a
 *   receipt with only lines and a total is still checked.
 */
export function checkLinesSum(invoice: Invoice): Issue[] {
  const { lineItems, subtotal, taxAmount, total, pricesIncludeTax } = invoice;
  if (lineItems.length === 0) return [];
  // If a line has no total we cannot know the real sum, so we don't guess.
  if (lineItems.some((line) => line.lineTotal === null)) return [];
  const sum = lineItems.reduce((acc, line) => acc + (line.lineTotal ?? 0), 0);

  if (!pricesIncludeTax && subtotal !== null) {
    if (amountsMatch(sum, subtotal)) return [];
    return [
      {
        check: "lines-sum",
        field: "subtotal",
        message: `Line items add up to ${formatAmount(sum)}, but the subtotal says ${formatAmount(subtotal)}.`,
      },
    ];
  }

  if (total === null) return [];
  // Tax is added on top of the lines only when prices exclude it and it is shown.
  const addsTax = !pricesIncludeTax && taxAmount !== null;
  const expected = addsTax ? sum + taxAmount : sum;
  if (amountsMatch(expected, total)) return [];

  return [
    {
      check: "lines-sum",
      field: "total",
      message: addsTax
        ? `Line items ${formatAmount(sum)} + tax ${formatAmount(taxAmount)} = ${formatAmount(expected)}, but the total says ${formatAmount(total)}.`
        : `Line items add up to ${formatAmount(sum)}, but the total says ${formatAmount(total)}.`,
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

/**
 * Each tax rate is a percentage between 0 and 100. 0 is valid (tax-exempt).
 * A rate between 0 and 1 is most likely a fraction (0.2 for 20%).
 */
export function checkTaxRates(invoice: Invoice): Issue[] {
  return invoice.taxRates.flatMap((rate, index): Issue[] => {
    const field = `taxRates.${index}` as const;
    if (rate < 0) {
      return [{ check: "tax-rate-range", field, severity: "error", message: "A tax rate can't be negative." }];
    }
    if (rate > 100) {
      return [{ check: "tax-rate-range", field, severity: "error", message: "A tax rate can't be above 100%." }];
    }
    if (rate > 0 && rate < 1) {
      return [
        {
          check: "tax-rate-range",
          field,
          message: `Looks like a fraction. Did you mean ${formatNumber(rate * 100)}%?`,
        },
      ];
    }
    return [];
  });
}

/**
 * With a single tax rate, the tax amount is the tax contained in the total:
 * total × rate / (100 + rate). Using the total (not the subtotal) gives the
 * same answer on a consistent invoice whether or not prices include tax, and
 * does not depend on which amount was read as the subtotal.
 *
 * A warning only: untaxed items in the total (tips, stamp fees, deposits)
 * make a correct invoice differ. Skipped with several rates (the split is
 * unknown), for a rate already flagged by checkTaxRates, and when another
 * check already flags the total: a wrong total would otherwise be blamed on
 * the tax amount as well.
 *
 * A rate of 0 (tax-exempt) needs no total: it only warns when a tax amount
 * is shown anyway.
 */
export function checkTaxMath(invoice: Invoice): Issue[] {
  const { taxRates, taxAmount, total } = invoice;
  if (taxRates.length !== 1 || taxAmount === null) return [];
  const [rate] = taxRates;

  if (rate === 0) {
    if (amountsMatch(taxAmount, 0)) return [];
    return [{ check: "tax-math", field: "taxAmount", message: "The rate is 0% but there is a tax amount." }];
  }

  if (total === null || rate < 1 || rate > 100) return [];
  if (totalIsFlagged(invoice)) return [];

  const expected = (total * rate) / (100 + rate);
  if (amountsMatch(expected, taxAmount)) return [];

  return [
    {
      check: "tax-math",
      field: "taxAmount",
      message: `At ${formatNumber(rate)}%, a total of ${formatAmount(total)} includes ${formatAmount(expected)} of tax, but the tax amount says ${formatAmount(taxAmount)}.`,
    },
  ];
}

// --- Helpers -----------------------------------------------------------------

/** True when "subtotal + tax = total" or "lines add up" already flags the total. */
function totalIsFlagged(invoice: Invoice): boolean {
  return [...checkTotalMath(invoice), ...checkLinesSum(invoice)].some((issue) => issue.field === "total");
}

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
