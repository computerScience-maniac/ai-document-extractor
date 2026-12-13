import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import { runChecks } from "../../src/lib/invoice/checks";
import { invoiceSchema } from "../../src/lib/invoice/schema";
import { samples } from "../../src/lib/samples";

import { sampleDocuments } from "./data";

describe("sample documents", () => {
  for (const sample of sampleDocuments) {
    test(`${sample.id}: expected values are valid and fail only the intended checks`, () => {
      assert.equal(invoiceSchema.safeParse(sample.expected).success, true);
      assert.deepEqual(
        runChecks(sample.expected).map((issue) => issue.check),
        sample.expectedIssues,
      );
    });
  }

  test("the app's sample list matches the generated files", () => {
    assert.deepEqual(
      samples.map((s) => [s.id, s.fileName]),
      sampleDocuments.map((s) => [s.id, s.file]),
    );
    for (const sample of samples) {
      assert.equal(sample.url, `/samples/${sample.fileName}`);
      assert.ok(
        existsSync(path.join("public", "samples", sample.fileName)),
        `${sample.fileName} is missing: run npm run samples`,
      );
    }
  });
});
