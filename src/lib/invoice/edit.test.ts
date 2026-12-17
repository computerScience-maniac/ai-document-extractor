import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { Issue } from "./checks";
import {
  addLineItem,
  formatNumberInput,
  formatTaxRates,
  issuesByField,
  parseNumberInput,
  parseRateInput,
  rateIndexes,
  ratesFromBoxes,
  removeLineItem,
  sameValues,
  updateLineItem,
} from "./edit";
import { emptyInvoice } from "./schema";

describe("parseNumberInput", () => {
  test("reads plain and signed numbers", () => {
    assert.equal(parseNumberInput("42"), 42);
    assert.equal(parseNumberInput("-3.5"), -3.5);
    assert.equal(parseNumberInput("−12"), -12);
    assert.equal(parseNumberInput(".5"), 0.5);
  });

  test("an empty box means the value is missing", () => {
    assert.equal(parseNumberInput(""), null);
    assert.equal(parseNumberInput("   "), null);
  });

  test("reads English and European styles", () => {
    assert.equal(parseNumberInput("1,234.50"), 1234.5);
    assert.equal(parseNumberInput("1.234,50"), 1234.5);
    assert.equal(parseNumberInput("1 234,50"), 1234.5);
    assert.equal(parseNumberInput("12,5"), 12.5);
    assert.equal(parseNumberInput("12,50"), 12.5);
    assert.equal(parseNumberInput("1,234"), 1234);
    assert.equal(parseNumberInput("1,234,567"), 1234567);
    assert.equal(parseNumberInput("20%"), 20);
  });

  test("accepts a number still being typed", () => {
    assert.equal(parseNumberInput("12."), 12);
  });

  test("rejects text that is not a number", () => {
    assert.equal(parseNumberInput("abc"), undefined);
    assert.equal(parseNumberInput("-"), undefined);
    assert.equal(parseNumberInput("12a"), undefined);
    assert.equal(parseNumberInput("1.2.3"), undefined);
  });

  test("reads repeated dots and the Indian lakh style as thousands", () => {
    assert.equal(parseNumberInput("1.234.567"), 1234567);
    assert.equal(parseNumberInput("1.234.567,89"), 1234567.89);
    assert.equal(parseNumberInput("1,09,362.40"), 109362.4);
    assert.equal(parseNumberInput("-1,234.50"), -1234.5);
  });

  test("rejects badly grouped digits instead of joining them", () => {
    assert.equal(parseNumberInput("1,2,3"), undefined);
    assert.equal(parseNumberInput("12,34,5"), undefined);
    assert.equal(parseNumberInput("1,23.45"), undefined);
    assert.equal(parseNumberInput("1,234.567.8"), undefined);
  });

  test("rejects a number too large to hold, which would be saved as Infinity", () => {
    assert.equal(parseNumberInput("9".repeat(400)), undefined);
  });
});

describe("formatNumberInput", () => {
  test("shows amounts with two decimals, without grouping", () => {
    assert.equal(formatNumberInput(1234.5, 2), "1234.50");
    assert.equal(formatNumberInput(0.125, 2), "0.125");
    assert.equal(formatNumberInput(4), "4");
    assert.equal(formatNumberInput(null, 2), "");
  });
});

describe("tax rates", () => {
  test("each box holds one rate, with a decimal comma or dot", () => {
    assert.equal(parseRateInput("5,5"), 5.5);
    assert.equal(parseRateInput("5.5"), 5.5);
    assert.equal(parseRateInput("20%"), 20);
    assert.equal(parseRateInput("0"), 0);
    assert.equal(parseRateInput(""), null);
  });

  test("text that is not one number is refused instead of split into rates", () => {
    assert.equal(parseRateInput("5.5 20"), undefined);
    assert.equal(parseRateInput("5,5; 20"), undefined);
    assert.equal(parseRateInput("5,5 20"), undefined);
    assert.equal(parseRateInput(" 20 "), 20);
  });

  test("a negative or very large rate is still read, so the checks can explain it", () => {
    assert.equal(parseRateInput("-5"), -5);
    assert.equal(parseRateInput("150"), 150);
  });

  test("empty boxes are not saved", () => {
    assert.deepEqual(ratesFromBoxes([5.5, null, 20]), [5.5, 20]);
    assert.deepEqual(ratesFromBoxes([null]), []);
  });

  test("maps each box to its saved rate, so issues land under the right box", () => {
    assert.deepEqual(rateIndexes([5.5, null, 20]), [0, null, 1]);
  });

  test("exports list the rates separated by a comma and a space", () => {
    assert.equal(formatTaxRates([5.5, 20]), "5.5, 20");
    assert.equal(formatTaxRates([0]), "0");
  });
});

describe("line items", () => {
  test("add, change and remove lines without changing the original", () => {
    const original = emptyInvoice();
    const added = addLineItem(addLineItem(original));
    assert.equal(original.lineItems.length, 0);
    assert.equal(added.lineItems.length, 2);

    const changed = updateLineItem(added, 1, { description: "Desk lamp", quantity: 2 });
    assert.equal(changed.lineItems[1].description, "Desk lamp");
    assert.equal(changed.lineItems[1].quantity, 2);
    assert.equal(added.lineItems[1].description, "");

    const removed = removeLineItem(changed, 0);
    assert.deepEqual(
      removed.lineItems.map((line) => line.description),
      ["Desk lamp"],
    );
  });
});

test("issuesByField groups issues under their field", () => {
  const issues: Issue[] = [
    { check: "required-field", field: "total", message: "a" },
    { check: "total-math", field: "total", message: "b" },
    { check: "line-math", field: "lineItems.0.lineTotal", message: "c" },
  ];
  const grouped = issuesByField(issues);
  assert.equal(grouped.get("total")?.length, 2);
  assert.equal(grouped.get("lineItems.0.lineTotal")?.length, 1);
  assert.equal(grouped.get("subtotal"), undefined);
});

describe("sameValues", () => {
  const extracted = {
    ...emptyInvoice(),
    supplierName: "Maison Fournier",
    lineItems: [{ description: "Plateau", quantity: 18, unitPrice: 19.5, lineTotal: 351 }],
    taxRates: [10, 20],
    total: 682.14,
  };

  test("an untouched copy has the same values", () => {
    assert.equal(sameValues(structuredClone(extracted), extracted), true);
  });

  test("a value changed and typed back counts as unchanged", () => {
    const typed = updateLineItem(extracted, 0, { unitPrice: parseNumberInput("19.50")! });
    assert.equal(sameValues(typed, extracted), true);
    assert.equal(sameValues({ ...extracted, supplierName: "Maison Fournier " }, extracted), true);
  });

  test("a real change is noticed", () => {
    assert.equal(sameValues({ ...extracted, total: 682.15 }, extracted), false);
    assert.equal(sameValues({ ...extracted, total: null }, extracted), false);
    assert.equal(sameValues({ ...extracted, taxRates: [10] }, extracted), false);
    assert.equal(sameValues(removeLineItem(extracted, 0), extracted), false);
    assert.equal(sameValues({ ...extracted, pricesIncludeTax: true }, extracted), false);
  });
});
