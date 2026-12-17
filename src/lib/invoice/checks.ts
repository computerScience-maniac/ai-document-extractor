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
  /**
   * A correction offered as a button ("Use 3,422.50 (sum of the lines)"), set
   * only when exactly one value is clearly wrong. Never applied automatically.
   */
  fix?: Fix;
}

/** One value to put in one field, and where it comes from. */
export interface Fix {
  field: "subtotal" | "taxAmount" | "total";
  value: number;
  /** Where the value comes from, e.g. "sum of the lines". */
  source: string;
}

export function runChecks(invoice: Invoice): Issue[] {
  return withFixes(invoice, findIssues(invoice));
}

/** Every check, without suggested fixes. */
function findIssues(invoice: Invoice): Issue[] {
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
 * - the total (with any other charges), when the line prices already include
 *   tax (typical of European receipts): the tax is "of which", not added;
 * - otherwise the subtotal;
 * - and without a subtotal, the total minus the tax amount (if any) and the
 *   other charges, so a receipt with only lines and a total is still checked.
 */
export function checkLinesSum(invoice: Invoice): Issue[] {
  const { subtotal, taxAmount, total, pricesIncludeTax } = invoice;
  const sum = linesSum(invoice);
  if (sum === null) return [];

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
  const terms: Term[] = [["Line items", sum]];
  if (addsTax) terms.push(["tax", taxAmount]);
  terms.push(...otherChargesTerm(invoice));
  const expected = addUp(terms);
  if (amountsMatch(expected, total)) return [];

  const message =
    terms.length === 1
      ? `Line items add up to ${formatAmount(sum)}, but the total says ${formatAmount(total)}.`
      : `${sentence(terms)}, but the total says ${formatAmount(total)}.`;
  return [{ check: "lines-sum", field: "total", message }];
}

/**
 * Subtotal + tax + other charges = total.
 *
 * When the line prices already include tax, the tax amount is "of which":
 * the subtotal printed on such a receipt usually includes it too, and adding
 * it again would be wrong. Some documents still print a subtotal before tax
 * there, so either reading is accepted; the message shows the first.
 *
 * When the lines (with tax and other charges) make the total but the
 * subtotal is off, only the subtotal is wrong: checkLinesSum already flags
 * it, so the total is not flagged as well. (With prices that include tax,
 * checkLinesSum does not compare the subtotal, so this check still does.)
 */
export function checkTotalMath(invoice: Invoice): Issue[] {
  const { subtotal, taxAmount, total, pricesIncludeTax } = invoice;
  if (subtotal === null || total === null) return [];
  if (subtotalAloneIsWrong(invoice)) return [];

  const other = otherChargesTerm(invoice);
  const withoutTax: Term[] = [["Subtotal", subtotal], ...other];
  const withTax: Term[] = taxAmount === null ? withoutTax : [["Subtotal", subtotal], ["tax", taxAmount], ...other];

  if (pricesIncludeTax) {
    if (amountsMatch(addUp(withoutTax), total) || amountsMatch(addUp(withTax), total)) return [];
    const message =
      withoutTax.length === 1
        ? `Subtotal is ${formatAmount(subtotal)}, but the total says ${formatAmount(total)}.`
        : `${sentence(withoutTax)}, but the total says ${formatAmount(total)}.`;
    return [{ check: "total-math", field: "total", message: message + taxIncludedNote(invoice) }];
  }

  if (amountsMatch(addUp(withTax), total)) return [];
  const message =
    taxAmount === null && other.length === 0
      ? `Subtotal is ${formatAmount(subtotal)} and no tax is shown, but the total says ${formatAmount(total)}.`
      : `${sentence(withTax)}, but the total says ${formatAmount(total)}.`;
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
 * Other charges (stamp duty, tips, deposits) are usually not taxed, so the
 * tax is worked out on the total without them; a total with them (a taxed
 * delivery charge) is accepted too.
 *
 * A warning only: untaxed amounts that were not read as other charges make a
 * correct invoice differ. Skipped with several rates (the split is unknown),
 * for a rate already flagged by checkTaxRates, and when another check
 * already flags the total: a wrong total would otherwise be blamed on the
 * tax amount as well. A 0% rate printed without a base taxes nothing, so it
 * does not count as a second rate (see effectiveTaxRates).
 *
 * A rate of 0 (tax-exempt) needs no total: it only warns when a tax amount
 * is shown anyway.
 */
export function checkTaxMath(invoice: Invoice): Issue[] {
  const { taxAmount, total } = invoice;
  const rates = effectiveTaxRates(invoice);
  if (rates.length !== 1 || taxAmount === null) return [];
  const [rate] = rates;

  if (rate === 0) {
    if (amountsMatch(taxAmount, 0)) return [];
    return [{ check: "tax-math", field: "taxAmount", message: "The rate is 0% but there is a tax amount." }];
  }

  if (total === null || rate < 1 || rate > 100) return [];
  if (totalIsFlagged(invoice)) return [];

  const other = invoice.otherCharges ?? 0;
  const taxed = total - other;
  const expected = taxIn(taxed, rate);
  if (amountsMatch(expected, taxAmount) || amountsMatch(taxIn(total, rate), taxAmount)) return [];

  const base = other === 0 ? `a total of ${formatAmount(total)}` : `${formatAmount(taxed)} (the total without other charges)`;
  return [
    {
      check: "tax-math",
      field: "taxAmount",
      message: `At ${formatNumber(rate)}%, ${base} includes ${formatAmount(expected)} of tax, but the tax amount says ${formatAmount(taxAmount)}.`,
    },
  ];
}

/**
 * The tax rates that tax something. A 0% rate counts as a separate rate only
 * when it has a base: a receipt that prints "0%  0.00  0.00" in its tax table
 * next to its real rate still has a single rate, and is checked as such.
 */
export function effectiveTaxRates(invoice: Invoice): number[] {
  const { taxRates, zeroRateBase } = invoice;
  const zeroHasBase = zeroRateBase !== null && !amountsMatch(zeroRateBase, 0);
  const others = taxRates.filter((rate) => rate !== 0);
  if (zeroHasBase || others.length === 0) return taxRates;
  return others;
}

// --- Suggested fixes -------------------------------------------------------------

/**
 * Adds a suggested fix to the issues where exactly one value is clearly
 * wrong: the other amounts agree with each other and with the corrected
 * value. Where the cause is ambiguous (a wrong total, or a missing line?)
 * no fix is offered. A fix is only kept if applying it removes the issue
 * and raises no new one.
 */
/** The button text: "Use 3,422.50 (sum of the lines)". */
export function fixLabel(fix: Fix): string {
  return `Use ${formatAmount(fix.value)} (${fix.source})`;
}

function withFixes(invoice: Invoice, issues: Issue[]): Issue[] {
  return issues.map((issue) => {
    const fix = candidateFix(invoice, issue, issues);
    return fix && fixHelps(invoice, issues, fix) ? { ...issue, fix } : issue;
  });
}

function candidateFix(invoice: Invoice, issue: Issue, issues: Issue[]): Fix | null {
  const { subtotal, taxAmount, total, pricesIncludeTax } = invoice;
  const sum = linesSum(invoice);
  const other = invoice.otherCharges ?? 0;
  const otherText = other === 0 ? "" : " + other charges";
  const linesOk = !issues.some((i) => i.check === "line-math");
  const rates = effectiveTaxRates(invoice);
  const rate = rates.length === 1 && rates[0] > 0 ? rates[0] : null;

  // The subtotal disagrees with lines that are right one by one.
  if (issue.check === "lines-sum" && issue.field === "subtotal" && sum !== null && linesOk && total !== null) {
    return { field: "subtotal", value: round(sum), source: "sum of the lines" };
  }

  // No subtotal: the total disagrees with the lines, and the tax confirms the lines.
  if (issue.check === "lines-sum" && issue.field === "total" && sum !== null && linesOk) {
    if (rate === null || taxAmount === null) return null;
    const value = round(sum + (pricesIncludeTax ? 0 : taxAmount) + other);
    if (!amountsMatch(taxIn(value - other, rate), taxAmount)) return null;
    const source = pricesIncludeTax ? "sum of the lines" : "sum of the lines + tax";
    return { field: "total", value, source: source + otherText };
  }

  // Subtotal + tax ≠ total, on prices before tax: the lines confirm the
  // subtotal and the rate tells which of the tax and the total is wrong.
  if (issue.check === "total-math" && !pricesIncludeTax && subtotal !== null && total !== null) {
    if (rate === null || sum === null || !amountsMatch(sum, subtotal)) return null;
    const expectedTax = (subtotal * rate) / 100;
    if (taxAmount !== null && amountsMatch(taxAmount, expectedTax)) {
      return { field: "total", value: round(subtotal + taxAmount + other), source: "subtotal + tax" + otherText };
    }
    const value = round(total - subtotal - other);
    if (amountsMatch(value, expectedTax)) {
      return { field: "taxAmount", value, source: `${formatNumber(rate)}% of the subtotal` };
    }
  }
  return null;
}

/** True when the fix removes at least one issue and raises none. */
function fixHelps(invoice: Invoice, issues: Issue[], fix: Fix): boolean {
  const key = (issue: Issue) => `${issue.check} ${issue.field}`;
  const before = new Set(issues.map(key));
  const after = findIssues({ ...invoice, [fix.field]: fix.value }).map(key);
  return after.length < before.size && after.every((k) => before.has(k));
}

// --- Helpers -----------------------------------------------------------------

/** A named amount in a sum shown to the reviewer, e.g. ["tax", 1.97]. */
type Term = [label: string, value: number];

function addUp(terms: Term[]): number {
  return terms.reduce((acc, [, value]) => acc + value, 0);
}

/** "Subtotal 11.80 + other charges 0.03 = 11.83" */
function sentence(terms: Term[]): string {
  const parts = terms.map(([label, value]) => `${label} ${formatAmount(value)}`);
  return `${parts.join(" + ")} = ${formatAmount(addUp(terms))}`;
}

function otherChargesTerm(invoice: Invoice): Term[] {
  const { otherCharges } = invoice;
  return otherCharges === null || otherCharges === 0 ? [] : [["other charges", otherCharges]];
}

/** Said when prices include tax, so the reviewer sees why the tax is not added. */
function taxIncludedNote(invoice: Invoice): string {
  return invoice.pricesIncludeTax && invoice.taxAmount !== null
    ? ` (Prices include tax, so the tax amount ${formatAmount(invoice.taxAmount)} is already in them.)`
    : "";
}

/**
 * True when the subtotal disagrees with the lines (flagged by checkLinesSum)
 * while the lines, plus tax and other charges, make the total.
 */
function subtotalAloneIsWrong(invoice: Invoice): boolean {
  const { subtotal, taxAmount, total, pricesIncludeTax } = invoice;
  const sum = linesSum(invoice);
  if (pricesIncludeTax || sum === null || subtotal === null || total === null) return false;
  if (amountsMatch(sum, subtotal)) return false;
  return amountsMatch(sum + (taxAmount ?? 0) + (invoice.otherCharges ?? 0), total);
}

/** The sum of the line totals, or null without lines or when a line has no total. */
function linesSum(invoice: Invoice): number | null {
  const { lineItems } = invoice;
  if (lineItems.length === 0) return null;
  // If a line has no total we cannot know the real sum, so we don't guess.
  if (lineItems.some((line) => line.lineTotal === null)) return null;
  return lineItems.reduce((acc, line) => acc + (line.lineTotal ?? 0), 0);
}

/** The tax contained in an amount that includes it. */
function taxIn(amount: number, rate: number): number {
  return (amount * rate) / (100 + rate);
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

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

export function formatAmount(value: number): string {
  return amountFormat.format(value);
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)));
}
