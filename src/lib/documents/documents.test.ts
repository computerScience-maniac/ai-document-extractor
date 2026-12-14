import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { emptyInvoice } from "@/lib/invoice/schema";

import { checkFile, requestExtraction, UploadError } from "./api";
import { fileFingerprint } from "./fingerprint";
import { TaskQueue } from "./queue";
import { createEntry, documentsReducer, initialDocumentsState, type DocumentsState } from "./state";

function entry(fileName: string, error?: string) {
  return createEntry({ file: new Blob(["x"]), fileName, previewUrl: "blob:test", error });
}

function withDocuments(...names: string[]): DocumentsState {
  return documentsReducer(initialDocumentsState, {
    type: "added",
    documents: names.map((name) => entry(name)),
  });
}

describe("document list", () => {
  test("new files wait for their turn and the first one is shown", () => {
    const state = withDocuments("a.pdf", "b.png");
    assert.deepEqual(
      state.documents.map((doc) => [doc.status, doc.previewKind]),
      [
        ["waiting", "pdf"],
        ["waiting", "image"],
      ],
    );
    assert.equal(state.selectedId, state.documents[0].id);
  });

  test("a file known to be unusable starts as failed", () => {
    const doc = entry("notes.docx", "Only PDF, JPG and PNG files are supported.");
    assert.equal(doc.status, "failed");
    assert.equal(doc.canRetry, false);
  });

  test("goes from waiting to processing to ready", () => {
    let state = withDocuments("a.pdf");
    const { id } = state.documents[0];
    state = documentsReducer(state, { type: "started", id });
    assert.equal(state.documents[0].status, "processing");

    const invoice = { ...emptyInvoice(), supplierName: "Northwind" };
    state = documentsReducer(state, { type: "succeeded", id, invoice });
    assert.equal(state.documents[0].status, "ready");
    assert.equal(state.documents[0].invoice, invoice);
    assert.equal(state.documents[0].extracted, invoice);
  });

  test("a failure can be retried", () => {
    let state = withDocuments("a.pdf");
    const { id } = state.documents[0];
    state = documentsReducer(state, { type: "failed", id, error: "Busy", canRetry: true });
    assert.deepEqual([state.documents[0].status, state.documents[0].error], ["failed", "Busy"]);

    state = documentsReducer(state, { type: "retried", id });
    assert.deepEqual([state.documents[0].status, state.documents[0].error], ["waiting", ""]);
  });

  test("edits can be undone", () => {
    let state = withDocuments("a.pdf");
    const { id } = state.documents[0];
    const extracted = { ...emptyInvoice(), total: 10 };
    state = documentsReducer(state, { type: "succeeded", id, invoice: extracted });
    state = documentsReducer(state, { type: "edited", id, invoice: { ...extracted, total: 12 } });
    assert.equal(state.documents[0].invoice?.total, 12);
    assert.equal(state.documents[0].extracted?.total, 10);

    state = documentsReducer(state, { type: "reverted", id });
    assert.equal(state.documents[0].invoice, extracted);
  });

  test("removing the shown document shows its neighbour", () => {
    let state = withDocuments("a.pdf", "b.pdf", "c.pdf");
    const [a, b, c] = state.documents.map((doc) => doc.id);

    state = documentsReducer(state, { type: "selected", id: b });
    state = documentsReducer(state, { type: "removed", id: b });
    assert.equal(state.selectedId, c);

    state = documentsReducer(state, { type: "removed", id: c });
    assert.equal(state.selectedId, a);

    state = documentsReducer(state, { type: "removed", id: a });
    assert.deepEqual(state, { documents: [], selectedId: null });
  });

  test("a late answer for a removed document is ignored", () => {
    let state = withDocuments("a.pdf");
    const { id } = state.documents[0];
    state = documentsReducer(state, { type: "removed", id });
    const after = documentsReducer(state, { type: "succeeded", id, invoice: emptyInvoice() });
    assert.equal(after, state);
  });
});

describe("TaskQueue", () => {
  test("runs tasks in order, never more than the limit at once", async () => {
    const queue = new TaskQueue(2);
    const started: number[] = [];
    let running = 0;
    let maxRunning = 0;
    const finished: Promise<void>[] = [];

    for (let i = 0; i < 5; i++) {
      finished.push(
        new Promise((done) => {
          queue.add(async () => {
            started.push(i);
            running += 1;
            maxRunning = Math.max(maxRunning, running);
            await new Promise((resolve) => setTimeout(resolve, 5));
            running -= 1;
            done();
            if (i === 1) throw new Error("a failing task does not block the queue");
          });
        }),
      );
    }

    await Promise.all(finished);
    assert.deepEqual(started, [0, 1, 2, 3, 4]);
    assert.equal(maxRunning, 2);
  });
});

describe("checkFile", () => {
  test("accepts PDF, JPG and PNG up to 4 MB", () => {
    assert.equal(checkFile({ name: "invoice.PDF", size: 1000 }), null);
    assert.equal(checkFile({ name: "photo.jpeg", size: 1000 }), null);
    assert.equal(checkFile({ name: "scan.png", size: 4 * 1024 * 1024 }), null);
  });

  test("explains HEIC photos before uploading them", () => {
    assert.match(checkFile({ name: "IMG_0042.HEIC", size: 10 })!, /HEIC photos/);
    assert.match(checkFile({ name: "photo.heif", size: 10 })!, /HEIC photos/);
  });

  test("explains why a file is refused", () => {
    assert.match(checkFile({ name: "notes.docx", size: 10 })!, /Only PDF, JPG and PNG/);
    assert.match(checkFile({ name: "README", size: 10 })!, /Only PDF, JPG and PNG/);
    assert.match(checkFile({ name: "empty.pdf", size: 0 })!, /empty/);
    assert.match(checkFile({ name: "big.pdf", size: 5 * 1024 * 1024 })!, /larger than 4 MB/);
  });
});

describe("requestExtraction", () => {
  const file = new Blob(["%PDF-"]);
  const answer = (body: string, status: number) =>
    (async () => new Response(body, { status })) as typeof fetch;

  async function failure(fetchFn: typeof fetch): Promise<UploadError> {
    const error = await requestExtraction(file, "a.pdf", { fetchFn }).catch((err) => err);
    assert.ok(error instanceof UploadError);
    return error;
  }

  test("returns the extracted invoice", async () => {
    const invoice = { ...emptyInvoice(), total: 42 };
    const result = await requestExtraction(file, "a.pdf", { fetchFn: answer(JSON.stringify({ invoice }), 200) });
    assert.deepEqual(result, invoice);
  });

  test("decodes accented text sent as UTF-8", async () => {
    const descriptions = ["Côtes-du-Rhône, entrée, pièces", "Jalapeños, señor, ¿qué?", "Größe, Müller, Straße"];
    const invoice = {
      ...emptyInvoice(),
      lineItems: descriptions.map((description) => ({
        description,
        quantity: null,
        unitPrice: null,
        lineTotal: null,
      })),
    };
    // Raw UTF-8 bytes, as the server sends them over the network.
    const bytes = new TextEncoder().encode(JSON.stringify({ invoice }));
    const fetchFn = (async () =>
      new Response(bytes, { headers: { "content-type": "application/json" } })) as typeof fetch;

    const result = await requestExtraction(file, "a.pdf", { fetchFn });
    assert.deepEqual(
      result.lineItems.map((line) => line.description),
      descriptions,
    );
  });

  test("passes on the server's message", async () => {
    const error = await failure(answer(JSON.stringify({ error: "Not a document." }), 415));
    assert.equal(error.message, "Not a document.");
    assert.equal(error.canRetry, false);
  });

  test("offers a retry only for temporary problems", async () => {
    const cases: [string, number, boolean][] = [
      ["This doesn't look like an invoice or receipt.", 422, false],
      ["This file is larger than 4 MB. Please upload a smaller file.", 413, false],
      ["Only PDF, JPG and PNG files are supported.", 415, false],
      ["The demo has reached its AI limit for today. Please try again tomorrow.", 429, false],
      ["The AI service is busy right now. Please try again in a minute.", 503, true],
      ["We couldn't read this document reliably. Please try again.", 502, true],
    ];
    for (const [message, status, retryable] of cases) {
      // As the API answers: with the server's own `retryable` flag...
      const told = await failure(answer(JSON.stringify({ error: message, retryable }), status));
      assert.equal(told.canRetry, retryable, `${status} with flag`);
      // ...and from the status alone, should the flag ever be missing.
      const guessed = await failure(answer(JSON.stringify({ error: message }), status));
      assert.equal(guessed.canRetry, retryable, `${status} without flag`);
    }
  });

  test("tells a visitor's limit for the minute apart from the daily limit", async () => {
    const tooFast = await failure(
      answer(JSON.stringify({ error: "Please wait 20 seconds.", retryable: true, dailyLimit: false }), 429),
    );
    assert.equal(tooFast.canRetry, true);
    assert.equal(tooFast.dailyLimit, false);

    const doneForToday = await failure(
      answer(JSON.stringify({ error: "You've used today's 30 free documents.", retryable: false, dailyLimit: true }), 429),
    );
    assert.equal(doneForToday.canRetry, false);
    assert.equal(doneForToday.dailyLimit, true);
  });

  test("explains a timeout that answered with an HTML page", async () => {
    const error = await failure(answer("<html>Gateway Timeout</html>", 504));
    assert.match(error.message, /took too long/);
    assert.equal(error.canRetry, true);
  });

  test("explains a network failure", async () => {
    const error = await failure((async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch);
    assert.match(error.message, /Could not reach the server/);
    assert.equal(error.canRetry, true);
  });
});

describe("fileFingerprint", () => {
  test("is the same for the same content, whatever the file is called", async () => {
    const a = new File(["%PDF-1.7 invoice"], "invoice.pdf");
    const b = new File(["%PDF-1.7 invoice"], "invoice (1).pdf");
    const c = new File(["%PDF-1.7 other"], "invoice.pdf");
    assert.equal(await fileFingerprint(a), await fileFingerprint(b));
    assert.notEqual(await fileFingerprint(a), await fileFingerprint(c));
  });
});

describe("requestExtraction cancelling", () => {
  test("stops the request when the document is removed", async () => {
    const controller = new AbortController();
    const fetchFn = ((_url: string, init: RequestInit) =>
      new Promise((_, reject) =>
        init.signal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))),
      )) as typeof fetch;
    const pending = requestExtraction(new Blob(["%PDF-"]), "a.pdf", { signal: controller.signal, fetchFn });
    controller.abort();
    await assert.rejects(pending);
  });
});
