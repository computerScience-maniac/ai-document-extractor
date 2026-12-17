import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { describe, test } from "node:test";

import { runChecks } from "../../src/lib/invoice/checks";
import { invoiceSchema } from "../../src/lib/invoice/schema";

import { formatMoney, formatNumber, dates } from "./format";
import { testSet } from "./index";

describe("evaluation set", () => {
  test("has 15 to 25 documents with unique ids", () => {
    assert.ok(testSet.length >= 15 && testSet.length <= 25, `${testSet.length} documents`);
    assert.equal(new Set(testSet.map((d) => d.id)).size, testSet.length);
  });

  for (const doc of testSet) {
    test(`${doc.id}: valid, fails only its deliberate mistakes, file present and under 4 MB`, () => {
      assert.equal(invoiceSchema.safeParse(doc.expected).success, true);
      assert.deepEqual(
        runChecks(doc.expected).map((issue) => issue.check),
        doc.expectedIssues,
      );
      assert.ok(existsSync(doc.path), `${doc.path} is missing: run npm run test-set`);
      assert.ok(statSync(doc.path).size < 4 * 1024 * 1024);
    });
  }

  test("covers every kind of deliberate mistake the checks look for", () => {
    const planted = new Set(testSet.flatMap((d) => d.expectedIssues));
    for (const check of ["line-math", "lines-sum", "total-math", "due-before-issue"]) {
      assert.ok(planted.has(check as never), `no document with a ${check} mistake`);
    }
  });
});

describe("test-set formatting", () => {
  test("prints amounts the way each country does", () => {
    const base = { date: dates.dotted };
    assert.equal(formatMoney(1234.5, { ...base, decimal: ",", group: ".", symbol: "€", symbolAfter: true }), "1.234,50 €");
    assert.equal(formatMoney(1250, { ...base, decimal: ".", group: "'", symbol: "CHF", symbolSpace: true }), "CHF 1'250.00");
    assert.equal(formatMoney(-378, { ...base, decimal: ".", group: ",", symbol: "£" }), "-£378.00");
    assert.equal(formatNumber(109362.4, { ...base, decimal: ".", group: ",", indianGrouping: true, symbol: "₹" }), "1,09,362.40");
    assert.equal(formatNumber(1234567.8, { ...base, decimal: ".", group: ",", indianGrouping: true, symbol: "₹" }), "12,34,567.80");
  });

  test("prints dates the way each country does", () => {
    assert.equal(dates.dotted("2026-03-05"), "05.03.2026");
    assert.equal(dates.monthFirst("2026-03-05"), "03/05/2026");
    assert.equal(dates.dashed("2026-03-05"), "05-03-2026");
    assert.equal(dates.monthName("2026-03-05"), "Mar 5, 2026");
  });
});
