import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { effectiveTaxRates, fixLabel, isValidDate, runChecks, summarize, type CheckId, type Issue } from "./checks";
import { emptyInvoice, invoiceSchema, type Invoice } from "./schema";

/** A correct invoice; each test changes one thing. */
function validInvoice(): Invoice {
  return {
    ...emptyInvoice(),
    supplierName: "Northwind Office Supplies",
    supplierAddress: "12 Harbour Street, Bristol BS1 4XX",
    supplierTaxId: "GB123456789",
    customerName: "Bluebell Design Studio",
    documentNumber: "INV-2026-0042",
    issueDate: "2026-11-02",
    dueDate: "2026-12-02",
    currency: "GBP",
    lineItems: [
      { description: "A4 paper, 5 reams", quantity: 4, unitPrice: 18.5, lineTotal: 74 },
      { description: "Desk lamp", quantity: 2, unitPrice: 39.99, lineTotal: 79.98 },
      { description: "Delivery", quantity: 1, unitPrice: 6.02, lineTotal: 6.02 },
    ],
    subtotal: 160,
    taxRates: [20],
    taxAmount: 32,
    total: 192,
  };
}

function checkIds(invoice: Invoice): CheckId[] {
  return runChecks(invoice).map((issue) => issue.check);
}

describe("a correct invoice", () => {
  test("passes every check", () => {
    assert.deepEqual(runChecks(validInvoice()), []);
    assert.deepEqual(summarize([]), { ok: true, label: "All checks passed" });
  });

  test("tolerates a few cents of rounding", () => {
    const invoice = validInvoice();
    invoice.lineItems[1].lineTotal = 79.97; // 2 × 39.99 = 79.98
    invoice.subtotal = 159.99;
    invoice.total = 192.03;
    assert.deepEqual(runChecks(invoice), []);
  });

  test("does not trip on floating-point noise", () => {
    const invoice = validInvoice();
    invoice.lineItems = [
      { description: "A", quantity: 1, unitPrice: 0.1, lineTotal: 0.1 },
      { description: "B", quantity: 1, unitPrice: 0.2, lineTotal: 0.2 },
    ];
    invoice.subtotal = 0.3;
    invoice.taxAmount = 0;
    invoice.total = 0.3;
    assert.deepEqual(runChecks(invoice), []);
  });
});

describe("line math: quantity × unit price = line total", () => {
  test("flags a wrong line total on the right line", () => {
    const invoice = validInvoice();
    invoice.lineItems[1].lineTotal = 89.98;
    invoice.subtotal = 170;
    invoice.taxAmount = 34;
    invoice.total = 204;

    const issues = runChecks(invoice);
    assert.equal(issues.length, 1);
    assert.equal(issues[0].check, "line-math");
    assert.equal(issues[0].field, "lineItems.1.lineTotal");
    assert.equal(
      issues[0].message,
      "2 × 39.99 = 79.98, but the line total says 89.98.",
    );
  });

  test("skips a line without a unit price or a line total", () => {
    const noUnitPrice = validInvoice();
    noUnitPrice.lineItems[0].unitPrice = null;
    assert.deepEqual(runChecks(noUnitPrice), []);
  });

  test("a line without a quantity counts as 1", () => {
    const fine = validInvoice();
    fine.lineItems[2].quantity = null; // Delivery: 6.02 = 6.02
    assert.deepEqual(runChecks(fine), []);

    const wrong = validInvoice();
    wrong.lineItems[0].quantity = null; // 18.50, but the line total says 74.00
    const issues = runChecks(wrong);
    assert.deepEqual(issues.map((i) => [i.check, i.field]), [["line-math", "lineItems.0.lineTotal"]]);
    assert.equal(
      issues[0].message,
      "1 × 18.50 = 18.50 (no quantity shown), but the line total says 74.00.",
    );
  });
});

describe("line items add up to the subtotal", () => {
  test("flags a subtotal that does not match", () => {
    const invoice = validInvoice();
    invoice.subtotal = 170;
    invoice.taxAmount = 34;
    invoice.total = 204;

    const issues = runChecks(invoice);
    assert.deepEqual(issues.map((i) => i.check), ["lines-sum"]);
    assert.equal(issues[0].field, "subtotal");
    assert.equal(
      issues[0].message,
      "Line items add up to 160.00, but the subtotal says 170.00.",
    );
  });

  test("is skipped when a line has no total", () => {
    const invoice = validInvoice();
    invoice.lineItems[2].lineTotal = null;
    assert.deepEqual(runChecks(invoice), []);
  });

  test("is skipped when there is no subtotal or no lines", () => {
    const noSubtotal = validInvoice();
    noSubtotal.subtotal = null;
    assert.deepEqual(runChecks(noSubtotal), []);

    const noLines = validInvoice();
    noLines.lineItems = [];
    assert.deepEqual(runChecks(noLines), []);
  });
});

describe("prices that include tax (European receipts)", () => {
  function receiptWithTaxIncluded(): Invoice {
    return {
      ...validInvoice(),
      documentType: "receipt",
      lineItems: [
        { description: "Croissant", quantity: 2, unitPrice: 1.3, lineTotal: 2.6 },
        { description: "Coffee", quantity: 1, unitPrice: 2.4, lineTotal: 2.4 },
      ],
      pricesIncludeTax: true,
      subtotal: null, // not printed on the receipt
      taxRates: [10],
      taxAmount: 0.45, // "incl. VAT 10%: 0.45"
      total: 5,
    };
  }

  test("lines are compared with the total, not the subtotal", () => {
    assert.deepEqual(runChecks(receiptWithTaxIncluded()), []);
  });

  test("a wrong total is flagged on the total", () => {
    const receipt = receiptWithTaxIncluded();
    receipt.total = 5.5;
    const issues = runChecks(receipt);
    assert.deepEqual(issues.map((i) => [i.check, i.field]), [["lines-sum", "total"]]);
    assert.equal(issues[0].message, "Line items add up to 5.00, but the total says 5.50.");
  });
});

describe("without a subtotal, the lines are checked against the total", () => {
  /** A receipt with only lines and a total, like the Vida Cafe one. */
  function receipt(changes: Partial<Invoice> = {}): Invoice {
    return {
      ...validInvoice(),
      documentType: "receipt",
      lineItems: [{ description: "Lunch menu", quantity: 1, unitPrice: null, lineTotal: 11 }],
      subtotal: null,
      taxRates: [],
      taxAmount: null,
      total: 11,
      ...changes,
    };
  }

  test("a receipt that adds up passes", () => {
    assert.deepEqual(runChecks(receipt()), []);
  });

  test("no tax amount: lines = total, warned on the total", () => {
    const issues = runChecks(receipt({ total: 10 }));
    assert.deepEqual(issues, [
      { check: "lines-sum", field: "total", message: "Line items add up to 11.00, but the total says 10.00." },
    ]);
  });

  test("tax shown and prices before tax: lines + tax = total", () => {
    const withTax = receipt({ taxRates: [10], taxAmount: 1.1, total: 12.1 });
    assert.deepEqual(runChecks(withTax), []);

    const issues = runChecks({ ...withTax, total: 11 });
    assert.deepEqual(issues, [
      {
        check: "lines-sum",
        field: "total",
        message: "Line items 11.00 + tax 1.10 = 12.10, but the total says 11.00.",
        // 10% of the lines is the tax shown: the lines and tax agree, the total is off.
        fix: { field: "total", value: 12.1, source: "sum of the lines + tax" },
      },
    ]);
  });

  test("prices include tax: lines = total, the tax is already in them", () => {
    const included = receipt({ pricesIncludeTax: true, taxRates: [10], taxAmount: 1, total: 11 });
    assert.deepEqual(runChecks(included), []);
    assert.deepEqual(
      runChecks({ ...included, total: 12 }).map((i) => [i.check, i.field]),
      [["lines-sum", "total"]],
    );
  });

  test("allows 5 cents of rounding, not more", () => {
    assert.deepEqual(runChecks(receipt({ total: 11.05 })), []);
    assert.deepEqual(runChecks(receipt({ total: 10.95 })), []);
    assert.equal(runChecks(receipt({ total: 11.06 })).length, 1);
    assert.equal(runChecks(receipt({ total: 10.94 })).length, 1);
  });

  test("is an orange warning", () => {
    assert.equal(runChecks(receipt({ total: 10 }))[0].severity, undefined);
  });

  test("skipped when a line has no total, or there are no lines", () => {
    const noLineTotal = receipt({
      lineItems: [{ description: "Lunch menu", quantity: 1, unitPrice: null, lineTotal: null }],
      total: 10,
    });
    assert.deepEqual(runChecks(noLineTotal), []);
    assert.deepEqual(runChecks(receipt({ lineItems: [], total: 10 })), []);
  });

  test("with a subtotal, the lines are still compared with the subtotal", () => {
    const issues = runChecks(receipt({ subtotal: 11, total: 11, lineItems: [{ description: "Lunch menu", quantity: 1, unitPrice: null, lineTotal: 10 }] }));
    assert.deepEqual(issues.map((i) => [i.check, i.field]), [["lines-sum", "subtotal"]]);
  });

  test("a wrong total is not also blamed on the tax amount", () => {
    const withTax = receipt({ taxRates: [10], taxAmount: 1.1, total: 15 });
    assert.deepEqual(runChecks(withTax).map((i) => i.check), ["lines-sum"]);
  });

  describe("changing one number to 10 always gives a warning (Vida Cafe receipt)", () => {
    for (const quantity of [1, null]) {
      const label = quantity === null ? "no quantity" : "quantity 1";

      test(`${label}: the unit price`, () => {
        const line = { description: "Lunch menu", quantity, unitPrice: 10, lineTotal: 11 };
        const issues = runChecks(receipt({ lineItems: [line] }));
        assert.deepEqual(issues.map((i) => [i.check, i.field]), [["line-math", "lineItems.0.lineTotal"]]);
      });

      test(`${label}: the line total`, () => {
        const line = { description: "Lunch menu", quantity, unitPrice: null, lineTotal: 10 };
        const issues = runChecks(receipt({ lineItems: [line] }));
        assert.deepEqual(issues.map((i) => [i.check, i.field]), [["lines-sum", "total"]]);
      });

      test(`${label}: the total`, () => {
        const line = { description: "Lunch menu", quantity, unitPrice: null, lineTotal: 11 };
        const issues = runChecks(receipt({ lineItems: [line], total: 10 }));
        assert.deepEqual(issues.map((i) => [i.check, i.field]), [["lines-sum", "total"]]);
      });
    }
  });
});

describe("subtotal + tax = total", () => {
  test("flags a total that does not match", () => {
    const invoice = validInvoice();
    invoice.total = 200;

    const issues = runChecks(invoice);
    // Only on the total: the tax amount is not blamed for a wrong total.
    assert.deepEqual(issues.map((i) => i.check), ["total-math"]);
    assert.equal(issues[0].field, "total");
    assert.equal(
      issues[0].message,
      "Subtotal 160.00 + tax 32.00 = 192.00, but the total says 200.00.",
    );
  });

  test("treats missing tax as zero, with its own message", () => {
    const invoice = validInvoice();
    invoice.taxRates = [];
    invoice.taxAmount = null;

    const issues = runChecks(invoice);
    assert.deepEqual(issues.map((i) => i.check), ["total-math"]);
    assert.match(issues[0].message, /no tax is shown/);

    invoice.total = 160;
    assert.deepEqual(runChecks(invoice), []);
  });
});

describe("tax rates: a percentage between 0 and 100", () => {
  const rateIssues = (taxRates: number[]): Issue[] =>
    runChecks({ ...validInvoice(), taxRates, taxAmount: null }).filter(
      (issue) => issue.check === "tax-rate-range",
    );

  test("a rate between 0 and 1 looks like a fraction: a warning", () => {
    assert.deepEqual(rateIssues([0.2]), [
      { check: "tax-rate-range", field: "taxRates.0", message: "Looks like a fraction. Did you mean 20%?" },
    ]);
    assert.match(rateIssues([0.055])[0].message, /Did you mean 5\.5%\?/);
  });

  test("a negative rate is an error", () => {
    assert.deepEqual(rateIssues([-5]), [
      { check: "tax-rate-range", field: "taxRates.0", severity: "error", message: "A tax rate can't be negative." },
    ]);
  });

  test("a rate above 100 is an error", () => {
    assert.deepEqual(rateIssues([150]), [
      { check: "tax-rate-range", field: "taxRates.0", severity: "error", message: "A tax rate can't be above 100%." },
    ]);
  });

  test("each issue points at its own rate", () => {
    assert.deepEqual(
      rateIssues([5.5, 0.2, 120]).map((issue) => [issue.field, issue.severity ?? "warning"]),
      [
        ["taxRates.1", "warning"],
        ["taxRates.2", "error"],
      ],
    );
  });

  test("0 (tax-exempt), 1, 100 and ordinary rates are fine", () => {
    assert.deepEqual(rateIssues([0, 1, 5.5, 20, 100]), []);
  });

  test("a tax-exempt invoice passes every check", () => {
    const exempt = { ...validInvoice(), taxRates: [0], taxAmount: 0, total: 160 };
    assert.deepEqual(runChecks(exempt), []);
  });

  test("a rate of 0 is not itself flagged", () => {
    assert.deepEqual(rateIssues([0]), []);
  });
});

describe("tax amount = total × rate / (100 + rate), with one rate", () => {
  const taxIssues = (invoice: Invoice) => runChecks(invoice).filter((i) => i.check === "tax-math");

  test("a correct invoice (prices before tax) passes", () => {
    assert.deepEqual(taxIssues(validInvoice()), []); // 192 × 20 / 120 = 32
  });

  test("a wrong tax amount is an orange warning on the tax amount", () => {
    const invoice = { ...validInvoice(), taxAmount: 30, total: 190 };
    assert.deepEqual(taxIssues(invoice), [
      {
        check: "tax-math",
        field: "taxAmount",
        message: "At 20%, a total of 190.00 includes 31.67 of tax, but the tax amount says 30.00.",
      },
    ]);
    assert.equal(taxIssues(invoice)[0].severity, undefined);
  });

  test("allows 5 cents of rounding, not more", () => {
    // No subtotal, so only this check looks at the tax amount (192 × 20 / 120 = 32).
    const receipt = (taxAmount: number): Invoice => ({
      ...validInvoice(),
      lineItems: [],
      subtotal: null,
      taxAmount,
    });
    assert.deepEqual(taxIssues(receipt(32.05)), []);
    assert.deepEqual(taxIssues(receipt(31.95)), []);
    assert.equal(taxIssues(receipt(32.06)).length, 1);
    assert.equal(taxIssues(receipt(31.94)).length, 1);
  });

  test("prices including tax: checked against the total, the subtotal is not needed", () => {
    const receipt: Invoice = {
      ...validInvoice(),
      lineItems: [],
      pricesIncludeTax: true,
      subtotal: null,
      taxRates: [5.5],
      taxAmount: 0.52, // 10.00 × 5.5 / 105.5 = 0.5213
      total: 10,
    };
    assert.deepEqual(taxIssues(receipt), []);
    assert.equal(taxIssues({ ...receipt, taxAmount: 0.6 }).length, 1);
  });

  test("does not depend on what was read as the subtotal", () => {
    // Prices include tax and the reader put the amount with tax in the
    // subtotal: subtotal × rate would complain, the total says it is right.
    const receipt: Invoice = {
      ...validInvoice(),
      lineItems: [],
      pricesIncludeTax: true,
      subtotal: 192,
      taxAmount: 32,
      total: 192,
    };
    assert.deepEqual(taxIssues(receipt), []);
  });

  test("skipped with several rates", () => {
    assert.deepEqual(taxIssues({ ...validInvoice(), taxRates: [5.5, 20], taxAmount: 99 }), []);
  });

  test("skipped without a tax amount or a total", () => {
    assert.deepEqual(taxIssues({ ...validInvoice(), taxAmount: null }), []);
    assert.deepEqual(taxIssues({ ...validInvoice(), total: null }), []);
  });

  test("skipped when the rate is already flagged as out of range or a fraction", () => {
    for (const rate of [0.2, -5, 150]) {
      assert.deepEqual(taxIssues({ ...validInvoice(), taxRates: [rate] }), []);
    }
  });

  test("untaxed items (a tip) make it warn, which is why it is only a warning", () => {
    // The tip is in the subtotal and the total, so they still add up.
    const withTip = { ...validInvoice(), subtotal: 165, total: 197 };
    const issues = taxIssues(withTip);
    assert.equal(issues.length, 1);
    assert.equal(issues[0].severity, undefined);
  });

  test("skipped when the total does not add up: the total is flagged, not the tax", () => {
    const wrongTotal = { ...validInvoice(), total: 197 }; // 160 + 32 ≠ 197
    assert.deepEqual(
      runChecks(wrongTotal).map((issue) => [issue.check, issue.field]),
      [["total-math", "total"]],
    );
  });

  test("still runs without a subtotal (receipts), where nothing else checks the total", () => {
    const receipt = { ...validInvoice(), lineItems: [], subtotal: null, total: 197 };
    assert.equal(taxIssues(receipt).length, 1);
  });
});

describe("a 0% rate with a tax amount", () => {
  const taxIssues = (invoice: Invoice) => runChecks(invoice).filter((i) => i.check === "tax-math");
  const exempt = (taxAmount: number | null): Invoice => ({
    ...validInvoice(),
    taxRates: [0],
    taxAmount,
    total: 160 + (taxAmount ?? 0),
  });

  test("warns on the tax amount when it is above 5 cents", () => {
    assert.deepEqual(taxIssues(exempt(3)), [
      { check: "tax-math", field: "taxAmount", message: "The rate is 0% but there is a tax amount." },
    ]);
    assert.equal(taxIssues(exempt(0.06)).length, 1);
  });

  test("a tax amount of 0, up to 5 cents, or none is fine", () => {
    assert.deepEqual(taxIssues(exempt(0)), []);
    assert.deepEqual(taxIssues(exempt(0.05)), []);
    assert.deepEqual(taxIssues(exempt(null)), []);
  });

  test("also warns for a negative tax amount (credit notes keep their signs)", () => {
    assert.equal(taxIssues(exempt(-3)).length, 1);
  });

  test("not with several rates, one of them 0", () => {
    assert.deepEqual(taxIssues({ ...validInvoice(), taxRates: [0, 20] }), []);
  });

  test("does not need a total", () => {
    assert.equal(taxIssues({ ...exempt(3), total: null }).length, 1);
  });
});

describe("dates", () => {
  test("accepts real dates and rejects impossible ones", () => {
    assert.equal(isValidDate("2026-11-02"), true);
    assert.equal(isValidDate("2028-02-29"), true); // leap year
    assert.equal(isValidDate("2026-02-29"), false);
    assert.equal(isValidDate("2026-02-30"), false);
    assert.equal(isValidDate("2026-13-01"), false);
    assert.equal(isValidDate("02/11/2026"), false);
    assert.equal(isValidDate(""), false);
  });

  test("flags an invalid date on its own field", () => {
    const invoice = validInvoice();
    invoice.dueDate = "2026-02-30";
    const issues = runChecks(invoice);
    assert.deepEqual(issues.map((i) => [i.check, i.field]), [["invalid-date", "dueDate"]]);
  });

  test("flags a due date before the issue date", () => {
    const invoice = validInvoice();
    invoice.dueDate = "2026-10-15";
    const issues = runChecks(invoice);
    assert.deepEqual(issues.map((i) => [i.check, i.field]), [["due-before-issue", "dueDate"]]);
    assert.equal(issues[0].message, "Due date 2026-10-15 is before the issue date 2026-11-02.");
  });

  test("allows a due date on the issue date, or no due date", () => {
    const sameDay = validInvoice();
    sameDay.dueDate = sameDay.issueDate;
    assert.deepEqual(runChecks(sameDay), []);

    const noDueDate = validInvoice();
    noDueDate.dueDate = "";
    assert.deepEqual(runChecks(noDueDate), []);
  });
});

describe("required fields", () => {
  test("flags a missing supplier, issue date and total", () => {
    const invoice = validInvoice();
    invoice.supplierName = "   ";
    invoice.issueDate = "";
    invoice.total = null;

    const issues = runChecks(invoice);
    assert.deepEqual(
      issues.map((i) => [i.check, i.field]),
      [
        ["required-field", "supplierName"],
        ["required-field", "issueDate"],
        ["required-field", "total"],
      ],
    );
    assert.deepEqual(summarize(issues), { ok: false, label: "3 issues to review" });
  });

  test("optional fields may be empty", () => {
    const invoice = validInvoice();
    invoice.supplierTaxId = "";
    invoice.customerName = "";
    invoice.documentNumber = "";
    assert.deepEqual(runChecks(invoice), []);
  });
});

describe("a document with a deliberate math error", () => {
  test("is caught, with one issue per mistake", () => {
    const invoice = validInvoice();
    invoice.lineItems[0].lineTotal = 47; // should be 74 (digits swapped)
    // subtotal and total still printed as if the line were correct

    assert.deepEqual(checkIds(invoice), ["line-math", "lines-sum"]);
    assert.deepEqual(summarize(runChecks(invoice)), {
      ok: false,
      label: "2 issues to review",
    });
  });
});

describe("summary label", () => {
  test("uses singular for one issue", () => {
    const invoice = validInvoice();
    invoice.dueDate = "2026-10-01"; // before the issue date
    assert.equal(summarize(runChecks(invoice)).label, "1 issue to review");
  });
});

describe("schema", () => {
  test("accepts a valid invoice", () => {
    assert.equal(invoiceSchema.safeParse(validInvoice()).success, true);
  });

  test("rejects numbers written as text and missing fields", () => {
    const asText = { ...validInvoice(), total: "192.00" };
    assert.equal(invoiceSchema.safeParse(asText).success, false);

    const missingCurrency: Partial<Invoice> = validInvoice();
    delete missingCurrency.currency;
    assert.equal(invoiceSchema.safeParse(missingCurrency).success, false);
  });

  test("rejects an unknown document type and negative tax rates", () => {
    assert.equal(
      invoiceSchema.safeParse({ ...validInvoice(), documentType: "contract" }).success,
      false,
    );
    assert.equal(
      invoiceSchema.safeParse({ ...validInvoice(), taxRates: [-5] }).success,
      false,
    );
  });
});

// --- Tax included, other charges, 0% rates, suggested fixes ----------------------

/**
 * A fictional supermarket receipt like the one found in live testing: prices
 * include 20% tax, a 0.03 stamp duty is added, and the tax table also prints
 * an empty 0% row. Lines 11.80, of which tax 1.97; total 11.83.
 */
function stampDutyReceipt(changes: Partial<Invoice> = {}): Invoice {
  return {
    ...emptyInvoice(),
    documentType: "receipt",
    supplierName: "Marché Atlas",
    issueDate: "2026-12-14",
    currency: "MAD",
    lineItems: [
      { description: "Lait 1L", quantity: 2, unitPrice: 3.9, lineTotal: 7.8 },
      { description: "Pain complet", quantity: 1, unitPrice: 4, lineTotal: 4 },
    ],
    pricesIncludeTax: true,
    subtotal: 11.8,
    taxRates: [20],
    taxAmount: 1.97,
    otherCharges: 0.03,
    total: 11.83,
    ...changes,
  };
}

describe("prices include tax: the tax amount is 'of which', never added", () => {
  test("the stamp-duty receipt passes every check", () => {
    assert.deepEqual(runChecks(stampDutyReceipt()), []);
  });

  test("does not add the tax to the subtotal (the 11.80 + 1.97 = 13.77 bug)", () => {
    const issues = runChecks(stampDutyReceipt());
    assert.ok(!issues.some((issue) => issue.message.includes("13.77")));
  });

  test("a subtotal printed before tax is accepted too", () => {
    assert.deepEqual(runChecks(stampDutyReceipt({ subtotal: 9.83 })), []);
  });

  test("a wrong total is shown without adding the tax, and says why", () => {
    const issues = runChecks(stampDutyReceipt({ total: 15, lineItems: [] }));
    assert.deepEqual(issues.map((i) => [i.check, i.field]), [["total-math", "total"]]);
    assert.equal(
      issues[0].message,
      "Subtotal 11.80 + other charges 0.03 = 11.83, but the total says 15.00. (Prices include tax, so the tax amount 1.97 is already in them.)",
    );
  });

  test("with the box unchecked, the tax is added as before", () => {
    const issues = runChecks(stampDutyReceipt({ pricesIncludeTax: false, lineItems: [] }));
    assert.deepEqual(issues.map((i) => [i.check, i.field]), [["total-math", "total"]]);
    assert.match(issues[0].message, /^Subtotal 11\.80 \+ tax 1\.97 \+ other charges 0\.03 = 13\.80/);
  });
});

describe("other charges (stamp duty, delivery, tips, deposits)", () => {
  /** Fictional: tax-included lines of 54.50, a 0.25 stamp duty, total 54.75. */
  const bigger = (changes: Partial<Invoice> = {}) =>
    stampDutyReceipt({
      lineItems: [{ description: "Courses", quantity: 1, unitPrice: 54.5, lineTotal: 54.5 }],
      subtotal: null,
      taxAmount: 9.08,
      otherCharges: 0.25,
      total: 54.75,
      ...changes,
    });

  test("are part of lines + other charges = total", () => {
    assert.deepEqual(runChecks(bigger()), []);
    const missing = runChecks(bigger({ otherCharges: null }));
    assert.deepEqual(missing.map((i) => [i.check, i.field]), [["lines-sum", "total"]]);
    assert.equal(missing[0].message, "Line items add up to 54.50, but the total says 54.75.");
  });

  test("are part of subtotal + tax + other charges = total", () => {
    const invoice = { ...validInvoice(), otherCharges: 5, total: 197 };
    assert.deepEqual(runChecks(invoice), []);
    const issues = runChecks({ ...invoice, total: 192 });
    assert.equal(issues[0].message, "Subtotal 160.00 + tax 32.00 + other charges 5.00 = 197.00, but the total says 192.00.");
  });

  test("are left out of the taxed amount", () => {
    // 20% contained in 54.50 is 9.08; in 54.75 it would be 9.13.
    assert.deepEqual(runChecks(bigger()), []);
    const issues = runChecks(bigger({ taxAmount: 8 }));
    assert.deepEqual(issues.map((i) => i.check), ["tax-math"]);
    assert.match(issues[0].message, /54\.50 \(the total without other charges\) includes 9\.08 of tax/);
  });

  test("a taxed charge (delivery) still passes", () => {
    // 20% contained in the whole 120 total, delivery included.
    const invoice = { ...validInvoice(), lineItems: [], subtotal: 95, taxAmount: 20, otherCharges: 5, total: 120 };
    assert.deepEqual(runChecks(invoice), []);
  });
});

describe("a 0% rate counts as a separate rate only with a tax base", () => {
  test("the misread rate 9.83 next to an empty 0% row is caught", () => {
    const misread = stampDutyReceipt({ taxRates: [0, 9.83] });
    const issues = runChecks(misread);
    assert.deepEqual(issues.map((i) => i.check), ["tax-math"]);
    assert.match(issues[0].message, /^At 9\.83%/);
  });

  test("a 0% rate with a base of 0 is ignored too", () => {
    assert.deepEqual(checkIds(stampDutyReceipt({ taxRates: [0, 9.83], zeroRateBase: 0 })), ["tax-math"]);
    assert.deepEqual(checkIds(stampDutyReceipt({ taxRates: [20, 0], zeroRateBase: 0 })), []);
  });

  test("a 0% rate with a base is a second rate: the split is unknown, no tax check", () => {
    assert.deepEqual(checkIds(stampDutyReceipt({ taxRates: [0, 9.83], zeroRateBase: 3.5 })), []);
  });

  test("a document taxed only at 0% keeps its 0% check", () => {
    const exempt = { ...validInvoice(), taxRates: [0], taxAmount: 0, total: 160 };
    assert.deepEqual(runChecks(exempt), []);
    assert.deepEqual(checkIds({ ...exempt, taxAmount: 5, total: 165 }), ["tax-math"]);
  });

  test("effectiveTaxRates", () => {
    assert.deepEqual(effectiveTaxRates(stampDutyReceipt({ taxRates: [0, 20] })), [20]);
    assert.deepEqual(effectiveTaxRates(stampDutyReceipt({ taxRates: [0, 20], zeroRateBase: 4 })), [0, 20]);
    assert.deepEqual(effectiveTaxRates(stampDutyReceipt({ taxRates: [0] })), [0]);
    assert.deepEqual(effectiveTaxRates(stampDutyReceipt({ taxRates: [5.5, 20] })), [5.5, 20]);
  });
});

describe("suggested fixes: only when exactly one value is clearly wrong", () => {
  const fixes = (invoice: Invoice) =>
    runChecks(invoice).flatMap((issue) => (issue.fix ? [[issue.check, issue.fix] as const] : []));

  test("subtotal ≠ sum of the lines, and the lines + tax make the total: use the sum", () => {
    const issues = runChecks({ ...validInvoice(), subtotal: 150 });
    const subtotalIssue = issues.find((i) => i.check === "lines-sum")!;
    assert.deepEqual(subtotalIssue.fix, { field: "subtotal", value: 160, source: "sum of the lines" });
    assert.equal(fixLabel(subtotalIssue.fix!), "Use 160.00 (sum of the lines)");
    // One button only: the total check, also failing, offers nothing.
    assert.equal(issues.filter((i) => i.fix).length, 1);
  });

  test("the button reads with thousands separators", () => {
    assert.equal(fixLabel({ field: "subtotal", value: 3422.5, source: "sum of the lines" }), "Use 3,422.50 (sum of the lines)");
  });

  test("no fix when subtotal + tax = total agree: a line may be missing", () => {
    assert.deepEqual(fixes({ ...validInvoice(), subtotal: 170, taxAmount: 34, total: 204 }), []);
  });

  test("no fix while a line has its own mistake", () => {
    const invoice = validInvoice();
    invoice.lineItems[0].lineTotal = 64; // 4 × 18.50 is 74
    assert.deepEqual(fixes({ ...invoice, subtotal: 160 }), []);
  });

  test("a wrong total, when the lines and the rate confirm subtotal and tax", () => {
    assert.deepEqual(fixes({ ...validInvoice(), total: 200 }), [
      ["total-math", { field: "total", value: 192, source: "subtotal + tax" }],
    ]);
  });

  test("a wrong tax amount, when the total and the rate confirm it", () => {
    assert.deepEqual(fixes({ ...validInvoice(), taxAmount: 23 }), [
      ["total-math", { field: "taxAmount", value: 32, source: "20% of the subtotal" }],
    ]);
  });

  test("no fix without a rate to tell the tax from the total", () => {
    assert.deepEqual(fixes({ ...validInvoice(), taxRates: [], total: 200 }), []);
  });

  test("no fix for the misread rate: rate or tax amount, it can't tell", () => {
    assert.deepEqual(fixes(stampDutyReceipt({ taxRates: [0, 9.83] })), []);
  });

  test("a receipt without subtotal: the total is fixed only when the tax confirms the lines", () => {
    const lines = stampDutyReceipt({ subtotal: null, otherCharges: null, total: 12.5 });
    // 20% contained in 11.80 is 1.97: the lines are right, the total is not.
    assert.deepEqual(fixes(lines), [["lines-sum", { field: "total", value: 11.8, source: "sum of the lines" }]]);
    // The tax agrees with the printed total instead: a line may be missing.
    assert.deepEqual(fixes({ ...lines, taxAmount: 2.08 }), []);
  });

  test("a fix is never applied by itself", () => {
    const invoice = { ...validInvoice(), subtotal: 150 };
    runChecks(invoice);
    assert.equal(invoice.subtotal, 150);
  });
});

describe("only the subtotal is flagged when the lines and the total agree", () => {
  /** Like the web studio sample: lines 3,422.50, subtotal misprinted 3,242.50, total right. */
  function webStudio(changes: Partial<Invoice> = {}): Invoice {
    return {
      ...validInvoice(),
      lineItems: [
        { description: "Website redesign", quantity: 1, unitPrice: 2800, lineTotal: 2800 },
        { description: "Hosting, 12 months", quantity: 12, unitPrice: 51.875, lineTotal: 622.5 },
      ],
      subtotal: 3242.5,
      taxRates: [],
      taxAmount: null,
      total: 3422.5,
      ...changes,
    };
  }

  test("the subtotal is flagged, the total is not", () => {
    const issues = runChecks(webStudio());
    assert.deepEqual(issues.map((i) => [i.check, i.field]), [["lines-sum", "subtotal"]]);
    assert.equal(fixLabel(issues[0].fix!), "Use 3,422.50 (sum of the lines)");
  });

  test("also with tax and other charges", () => {
    const issues = runChecks(webStudio({ taxRates: [10], taxAmount: 342.25, otherCharges: 15, total: 3779.75 }));
    assert.deepEqual(issues.map((i) => [i.check, i.field]), [["lines-sum", "subtotal"]]);
  });

  test("when the total disagrees with the lines too, both are flagged", () => {
    assert.deepEqual(checkIds(webStudio({ total: 3300 })), ["lines-sum", "total-math"]);
  });

  test("with prices that include tax, a wrong subtotal is still caught on the total", () => {
    const receipt = webStudio({ pricesIncludeTax: true, taxRates: [20], taxAmount: 570.42 });
    assert.deepEqual(checkIds(receipt), ["total-math"]);
  });
});
