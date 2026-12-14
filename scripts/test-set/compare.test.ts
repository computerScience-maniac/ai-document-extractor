import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { emptyInvoice, type Invoice } from "../../src/lib/invoice/schema";

import { compareInvoice, differences, FIELDS } from "./compare";

const expected: Invoice = {
  ...emptyInvoice(),
  supplierName: "Druckerei Weißhaupt GmbH",
  supplierTaxId: "GB 482 7710 36",
  issueDate: "2026-11-24",
  currency: "EUR",
  lineItems: [
    { description: "Visitenkarten 350 g", quantity: 4, unitPrice: 38.9, lineTotal: 155.6 },
    { description: "Flyer", quantity: 1, unitPrice: 189, lineTotal: 189 },
  ],
  subtotal: 344.6,
  taxRates: [9, 9],
  taxAmount: 62.03,
  total: 406.63,
};

describe("compareInvoice", () => {
  test("a perfect extraction is right on every field", () => {
    const result = compareInvoice(expected, structuredClone(expected));
    assert.ok(FIELDS.every((field) => result.correct[field]));
    assert.deepEqual(result.cells, { correct: 8, total: 8 });
  });

  test("ignores case, spaces and punctuation in text, and order or repeats in tax rates", () => {
    const result = compareInvoice(expected, {
      ...expected,
      supplierName: "DRUCKEREI WEISSHAUPT GMBH".replace("SS", "ß"),
      supplierTaxId: "GB482771036",
      taxRates: [9],
    });
    assert.ok(result.correct.supplierName);
    assert.ok(result.correct.supplierTaxId);
    assert.ok(result.correct.taxRates);
  });

  test("amounts must match to the cent, and an invented value is wrong", () => {
    const result = compareInvoice(expected, { ...expected, total: 406.6, dueDate: "2026-12-08" });
    assert.equal(result.correct.total, false);
    assert.equal(result.correct.dueDate, false); // not printed, so it must stay empty
    assert.equal(result.correct.subtotal, true);
  });

  test("counts wrong, missing and extra line item cells", () => {
    const oneWrong = compareInvoice(expected, {
      ...expected,
      lineItems: [{ ...expected.lineItems[0], lineTotal: 165.6 }, expected.lineItems[1]],
    });
    assert.equal(oneWrong.correct.lineItems, false);
    assert.deepEqual(oneWrong.cells, { correct: 7, total: 8 });

    const missing = compareInvoice(expected, { ...expected, lineItems: [expected.lineItems[0]] });
    assert.deepEqual(missing.cells, { correct: 4, total: 8 });

    const extra = compareInvoice(expected, {
      ...expected,
      lineItems: [...expected.lineItems, { description: "Subtotal", quantity: null, unitPrice: null, lineTotal: 344.6 }],
    });
    assert.deepEqual(extra.cells, { correct: 8, total: 12 });
  });

  test("explains what is wrong", () => {
    const actual = { ...expected, total: 460.63 };
    assert.deepEqual(differences(expected, actual, compareInvoice(expected, actual)), [
      "total: expected 406.63, got 460.63",
    ]);
  });
});
