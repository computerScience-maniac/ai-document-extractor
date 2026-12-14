import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { runChecks } from "@/lib/invoice/checks";
import { samples } from "@/lib/samples";

import { sampleDocuments } from "../../../scripts/samples/data";
import { compareInvoice, differences } from "../../../scripts/test-set/compare";

import { findSampleAnswer } from "./index";

const readSample = async (url: string) => new Uint8Array(await readFile(`public${url}`));

for (const sample of samples) {
  test(`${sample.id} has a stored answer that matches its file and is correct`, async () => {
    const invoice = findSampleAnswer(await readSample(sample.url));
    assert.ok(invoice, "no stored answer for this file: run `npm run sample-answers`");

    const truth = sampleDocuments.find((doc) => doc.id === sample.id)!;
    assert.deepEqual(differences(truth.expected, invoice, compareInvoice(truth.expected, invoice)), []);
    assert.deepEqual(
      runChecks(invoice).map((issue) => issue.check).sort(),
      [...truth.expectedIssues].sort(),
    );
  });
}

test("other files have no stored answer, even a sample changed by one byte", async () => {
  const data = await readSample(samples[0].url);
  data[data.length - 1] ^= 1;
  assert.equal(findSampleAnswer(data), null);
  assert.equal(findSampleAnswer(new TextEncoder().encode("%PDF-1.7 something else")), null);
});

test("each call returns its own copy, so editing one result can't change the next", async () => {
  const data = await readSample(samples[0].url);
  const first = findSampleAnswer(data)!;
  first.total = 0;
  assert.notEqual(findSampleAnswer(data)!.total, 0);
});
