import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { isValidDate, runChecks, summarize, type CheckId } from "./checks";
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
    invoice.total = 202;

    const issues = runChecks(invoice);
    assert.equal(issues.length, 1);
    assert.equal(issues[0].check, "line-math");
    assert.equal(issues[0].field, "lineItems.1.lineTotal");
    assert.equal(
      issues[0].message,
      "2 × 39.99 = 79.98, but the line total says 89.98.",
    );
  });

  test("skips a line when a value is missing", () => {
    const invoice = validInvoice();
    invoice.lineItems[0].quantity = null;
    assert.deepEqual(runChecks(invoice), []);
  });
});

describe("line items add up to the subtotal", () => {
  test("flags a subtotal that does not match", () => {
    const invoice = validInvoice();
    invoice.subtotal = 170;
    invoice.total = 202;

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

describe("subtotal + tax = total", () => {
  test("flags a total that does not match", () => {
    const invoice = validInvoice();
    invoice.total = 200;

    const issues = runChecks(invoice);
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
    invoice.total = 1;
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
