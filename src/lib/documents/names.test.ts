import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { emptyInvoice, type Invoice } from "@/lib/invoice/schema";

import { CORRECTED_LABEL, RESTORE_LABEL, retryLabel } from "./labels";
import { automaticName, documentName, documentNames, isMeaningfulFileName } from "./names";
import { createEntry, documentsReducer, initialDocumentsState } from "./state";

const atlas: Invoice = { ...emptyInvoice(), supplierName: "Marché Atlas", issueDate: "2026-12-14" };

describe("which file names say nothing", () => {
  test("camera, scanner and messaging names, and random codes", () => {
    for (const name of [
      "image.jpg",
      "IMG_20261214_093512.jpg",
      "IMG-20261214-WA0003.jpeg",
      "PXL_20261214_093512345.jpg",
      "WhatsApp Image 2026-12-14 at 10.12.33.jpeg",
      "Screenshot 2026-12-14 at 10.12.33.png",
      "scan0001.pdf",
      "Document (3).pdf",
      "3f9a1c2b7d.png",
      "a8f3e9c1-77b2-4c1e-9d0a-12ab34cd56ef.jpg",
      "XKQZ7731.pdf",
      "20261214_101233.jpg",
      "receipt.png",
    ]) {
      assert.equal(isMeaningfulFileName(name), false, name);
    }
  });

  test("names a person chose", () => {
    for (const name of [
      "bakery-receipt.jpg",
      "Atlas December.pdf",
      "Facture_Orange_2026-11.pdf",
      "rent Q4.pdf",
      "catering-invoice.pdf",
      "فاتورة المخبز.png",
    ]) {
      assert.equal(isMeaningfulFileName(name), true, name);
    }
  });
});

describe("document names", () => {
  test("automatic name: Supplier – date, or the supplier alone", () => {
    assert.equal(automaticName(atlas), "Marché Atlas – 2026-12-14");
    assert.equal(automaticName({ ...atlas, issueDate: "" }), "Marché Atlas");
    assert.equal(automaticName({ ...atlas, supplierName: " " }), null);
  });

  test("a meaningless file name is replaced once the document is read", () => {
    assert.equal(documentName({ name: "", fileName: "image.jpg", invoice: atlas }), "Marché Atlas – 2026-12-14");
    // Not read yet, or no supplier: the file name is all there is.
    assert.equal(documentName({ name: "", fileName: "image.jpg", invoice: null }), "image.jpg");
    assert.equal(documentName({ name: "", fileName: "image.jpg", invoice: emptyInvoice() }), "image.jpg");
  });

  test("a meaningful file name is kept", () => {
    assert.equal(documentName({ name: "", fileName: "Atlas December.pdf", invoice: atlas }), "Atlas December.pdf");
  });

  test("the reviewer's name always wins", () => {
    assert.equal(documentName({ name: "Groceries week 50", fileName: "image.jpg", invoice: atlas }), "Groceries week 50");
    assert.equal(documentName({ name: "Groceries", fileName: "Atlas December.pdf", invoice: atlas }), "Groceries");
  });

  test("the automatic name follows a corrected supplier", () => {
    const corrected = { ...atlas, supplierName: "Atlas Market" };
    assert.equal(documentName({ name: "", fileName: "image.jpg", invoice: corrected }), "Atlas Market – 2026-12-14");
  });

  test("two documents never share a name", () => {
    const names = documentNames([
      { id: "a", name: "", fileName: "image.jpg", invoice: atlas },
      { id: "b", name: "", fileName: "IMG_0002.jpg", invoice: atlas },
      { id: "c", name: "", fileName: "image.jpg", invoice: null },
      { id: "d", name: "", fileName: "image.jpg", invoice: null },
    ]);
    assert.deepEqual([...names.values()], [
      "Marché Atlas – 2026-12-14",
      "Marché Atlas – 2026-12-14 (2)",
      "image.jpg",
      "image.jpg (2)",
    ]);
  });
});

describe("renaming a document", () => {
  function readDocument() {
    const doc = createEntry({ file: new Blob(["x"]), fileName: "image.jpg", previewUrl: "blob:test" });
    let state = documentsReducer(initialDocumentsState, { type: "added", documents: [doc] });
    state = documentsReducer(state, { type: "succeeded", id: doc.id, invoice: atlas });
    return { state, id: doc.id };
  }

  test("a new document has no name of its own", () => {
    const { state } = readDocument();
    assert.equal(state.documents[0].name, "");
  });

  test("renaming keeps the name, trimmed; an empty name goes back to automatic", () => {
    const first = readDocument();
    const { id } = first;
    let { state } = first;
    state = documentsReducer(state, { type: "renamed", id, name: "  Groceries week 50 " });
    assert.equal(state.documents[0].name, "Groceries week 50");
    assert.equal(documentNames(state.documents).get(id), "Groceries week 50");

    state = documentsReducer(state, { type: "renamed", id, name: "   " });
    assert.equal(state.documents[0].name, "");
    assert.equal(documentNames(state.documents).get(id), "Marché Atlas – 2026-12-14");
  });

  test("restoring the AI's reading keeps the name", () => {
    const first = readDocument();
    const { id } = first;
    let { state } = first;
    state = documentsReducer(state, { type: "renamed", id, name: "Groceries" });
    state = documentsReducer(state, { type: "edited", id, invoice: { ...atlas, total: 3 } });
    state = documentsReducer(state, { type: "reverted", id });
    assert.equal(state.documents[0].name, "Groceries");
  });
});

describe("wording", () => {
  test("after edits, and to undo them", () => {
    assert.equal(CORRECTED_LABEL, "✓ Corrected by you");
    assert.equal(RESTORE_LABEL, "Restore the AI's reading");
  });

  test("the retry chip", () => {
    assert.equal(retryLabel({ attempt: 3, of: 3 }), "Retrying (try 3 of 3)");
    assert.equal(retryLabel({ attempt: 2, of: 3 }), "Retrying (try 2 of 3)");
  });
});
