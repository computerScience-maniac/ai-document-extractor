import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { emptyInvoice, type Invoice } from "@/lib/invoice/schema";

import { requestExtraction, UploadError, UNRELIABLE_ANSWER_MESSAGE } from "./api";
import { createEntry, documentsReducer, initialDocumentsState, type DocumentEntry } from "./state";
import { fromStored, toStoredDetails, type StoredDetails } from "./storage";

const file = new Blob(["%PDF-"]);
const answer = (body: string, status: number, headers: Record<string, string> = {}) =>
  (async () => new Response(body, { status, headers })) as typeof fetch;

async function failure(fetchFn: typeof fetch, options: { timeoutMs?: number } = {}): Promise<UploadError> {
  const error = await requestExtraction(file, "a.pdf", { fetchFn, ...options }).catch((err) => err);
  assert.ok(error instanceof UploadError, String(error));
  return error;
}

describe("the page checks every answer (bug 2)", () => {
  test("an answer of the wrong shape fails this document only, with a retry", async () => {
    for (const body of [{ invoice: { total: "lots" } }, { invoice: null }, {}, { invoice: { ...emptyInvoice(), lineItems: "x" } }]) {
      const error = await failure(answer(JSON.stringify(body), 200));
      assert.equal(error.message, UNRELIABLE_ANSWER_MESSAGE);
      assert.equal(error.canRetry, true);
    }
  });

  test("an empty 200 answer fails too", async () => {
    const error = await failure(answer("", 200));
    assert.equal(error.message, UNRELIABLE_ANSWER_MESSAGE);
  });

  test("a valid answer comes back as it was sent", async () => {
    const invoice: Invoice = { ...emptyInvoice(), supplierName: "Fictional Ltd", total: 12 };
    const result = await requestExtraction(file, "a.pdf", { fetchFn: answer(JSON.stringify({ invoice }), 200) });
    assert.deepEqual(result, invoice);
  });
});

describe("a request that never answers (bug 5)", () => {
  const never = ((_url: string, init: RequestInit) =>
    new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as typeof fetch;

  test("gives up after the time limit, with a retry", async () => {
    const error = await failure(never, { timeoutMs: 50 });
    assert.match(error.message, /took too long/);
    assert.equal(error.canRetry, true);
    assert.equal(error.autoRetryAfterSeconds, null);
  });

  test("removing the document still cancels it at once (not reported as a timeout)", async () => {
    const controller = new AbortController();
    const request = requestExtraction(file, "a.pdf", { fetchFn: never, signal: controller.signal, timeoutMs: 10_000 });
    controller.abort();
    const error = await request.catch((err) => err);
    assert.ok(!(error instanceof UploadError));
  });
});

describe("automatic retries when busy (A)", () => {
  const busy = JSON.stringify({ error: "The AI service is busy right now.", retryable: true });

  test("503: retried by itself, with the server's Retry-After when given", async () => {
    assert.equal((await failure(answer(busy, 503))).autoRetryAfterSeconds, 0);
    assert.equal((await failure(answer(busy, 503, { "Retry-After": "7" }))).autoRetryAfterSeconds, 7);
  });

  test("the per-minute limit (429, retryable) is retried after its Retry-After", async () => {
    const minute = JSON.stringify({ error: "Please wait 30 seconds.", retryable: true, dailyLimit: false });
    assert.equal((await failure(answer(minute, 429, { "Retry-After": "30" }))).autoRetryAfterSeconds, 30);
  });

  test("daily limits, file problems and unreliable answers are not retried by themselves", async () => {
    const cases: [string, number][] = [
      [JSON.stringify({ error: "Used today's 10 documents.", retryable: false, dailyLimit: true }), 429],
      [JSON.stringify({ error: "This file is larger than 4 MB.", retryable: false }), 413],
      [JSON.stringify({ error: "We couldn't read this document reliably.", retryable: true }), 502],
      [JSON.stringify({ error: "A problem on our side.", retryable: false }), 500],
      ["<html>timeout</html>", 504],
    ];
    for (const [body, status] of cases) {
      assert.equal((await failure(answer(body, status))).autoRetryAfterSeconds, null, `${status}`);
    }
  });
});

describe("document list: retries, restore, clear", () => {
  const add = (state = initialDocumentsState, name = "a.pdf") => {
    const doc = createEntry({ file, fileName: name, previewUrl: "" });
    return { state: documentsReducer(state, { type: "added", documents: [doc] }), doc };
  };

  test("ids stay unique across visits", () => {
    const a = createEntry({ file, fileName: "a.pdf", previewUrl: "" });
    const b = createEntry({ file, fileName: "b.pdf", previewUrl: "" });
    assert.notEqual(a.id, b.id);
    assert.match(a.id, /^doc-[a-z0-9]+-\d+$/);
  });

  test("a busy document waits with its try count, which clears when it ends", () => {
    const { state, doc } = add();
    const waiting = documentsReducer(state, { type: "retrying", id: doc.id, attempt: 2, of: 3 });
    assert.deepEqual([waiting.documents[0].status, waiting.documents[0].retry], ["waiting", { attempt: 2, of: 3 }]);
    const done = documentsReducer(waiting, { type: "succeeded", id: doc.id, invoice: emptyInvoice() });
    assert.equal(done.documents[0].retry, null);
    const failed = documentsReducer(waiting, { type: "failed", id: doc.id, error: "busy", canRetry: true });
    assert.equal(failed.documents[0].retry, null);
  });

  test("restored documents come first, and their selection is kept", () => {
    const { state } = add(initialDocumentsState, "new.pdf");
    const old1 = createEntry({ file, fileName: "old1.pdf", previewUrl: "" });
    const old2 = createEntry({ file, fileName: "old2.pdf", previewUrl: "" });
    const restored = documentsReducer({ ...state, selectedId: null }, { type: "restored", documents: [old1, old2], selectedId: old2.id });
    assert.deepEqual(restored.documents.map((d) => d.fileName), ["old1.pdf", "old2.pdf", "new.pdf"]);
    assert.equal(restored.selectedId, old2.id);
  });

  test("restoring twice does not duplicate documents", () => {
    const old = createEntry({ file, fileName: "old.pdf", previewUrl: "" });
    const once = documentsReducer(initialDocumentsState, { type: "restored", documents: [old], selectedId: null });
    const twice = documentsReducer(once, { type: "restored", documents: [old], selectedId: null });
    assert.equal(twice.documents.length, 1);
  });

  test("Clear all empties the list", () => {
    const { state } = add();
    assert.deepEqual(documentsReducer(state, { type: "cleared" }), initialDocumentsState);
  });
});

describe("documents kept in the browser (B)", () => {
  function entry(changes: Partial<DocumentEntry>): DocumentEntry {
    return { ...createEntry({ file, fileName: "a.pdf", previewUrl: "blob:x" }), ...changes };
  }
  const invoice: Invoice = { ...emptyInvoice(), supplierName: "Fictional Ltd", total: 12 };

  test("the file, the preview URL and the retry count are not part of the saved details", () => {
    const saved = toStoredDetails(entry({ retry: { attempt: 2, of: 3 } }), 4);
    assert.equal("file" in saved, false);
    assert.equal("previewUrl" in saved, false);
    assert.equal("retry" in saved, false);
    assert.equal(saved.order, 4);
  });

  test("read documents come back with their corrections, in list order", () => {
    const corrected = { ...invoice, supplierName: "Corrected Ltd" };
    const a = entry({ status: "ready", extracted: invoice, invoice: corrected });
    const b = entry({ status: "failed", error: "Not an invoice.", canRetry: false });
    const details = [toStoredDetails(b, 1), toStoredDetails(a, 0)];
    const { documents, toRead } = fromStored(details, new Map([[a.id, file], [b.id, file]]));
    assert.deepEqual(documents.map((d) => d.id), [a.id, b.id]);
    assert.equal(documents[0].invoice?.supplierName, "Corrected Ltd");
    assert.equal(documents[0].extracted?.supplierName, "Fictional Ltd");
    assert.equal(documents[1].error, "Not an invoice.");
    assert.deepEqual(toRead, []);
  });

  test("documents being read when the page closed are read again", () => {
    const a = entry({ status: "processing" });
    const b = entry({ status: "waiting" });
    const { documents, toRead } = fromStored([toStoredDetails(a, 0), toStoredDetails(b, 1)], new Map([[a.id, file], [b.id, file]]));
    assert.deepEqual(documents.map((d) => d.status), ["waiting", "waiting"]);
    assert.deepEqual(toRead, [a.id, b.id]);
  });

  test("saved values in an old or broken format are not trusted: the document is read again", () => {
    const broken = { ...toStoredDetails(entry({ status: "ready", extracted: invoice, invoice }), 0) } as StoredDetails;
    // A copy: the shared invoice must stay valid for the tests after this one.
    broken.invoice = { ...invoice, total: "twelve" as unknown as number };
    const { documents, toRead } = fromStored([broken], new Map([[broken.id, file]]));
    assert.equal(documents[0].status, "waiting");
    assert.equal(documents[0].invoice, null);
    assert.deepEqual(toRead, [broken.id]);
  });

  test("documents saved before names and other charges existed stay read, not read again", () => {
    const old = toStoredDetails(entry({ status: "ready", extracted: invoice, invoice }), 0) as unknown as Record<string, unknown>;
    delete old.name;
    for (const key of ["extracted", "invoice"]) {
      const saved = { ...(old[key] as Record<string, unknown>) };
      delete saved.otherCharges;
      delete saved.zeroRateBase;
      old[key] = saved;
    }
    const { documents, toRead } = fromStored([old as unknown as StoredDetails], new Map([[String(old.id), file]]));
    assert.equal(documents[0].status, "ready");
    assert.equal(documents[0].name, "");
    assert.equal(documents[0].invoice?.otherCharges, null);
    assert.equal(documents[0].invoice?.zeroRateBase, null);
    assert.deepEqual(toRead, []);
  });

  test("a renamed document keeps its name", () => {
    const a = entry({ status: "ready", extracted: invoice, invoice, name: "Groceries" });
    assert.equal(fromStored([toStoredDetails(a, 0)], new Map([[a.id, file]])).documents[0].name, "Groceries");
  });

  test("a document whose file was not saved is left out", () => {
    const a = entry({ status: "ready", extracted: invoice, invoice });
    assert.deepEqual(fromStored([toStoredDetails(a, 0)], new Map()).documents, []);
  });
});
