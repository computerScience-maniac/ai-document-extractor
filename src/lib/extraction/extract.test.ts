import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { AIQuotaError, AIUnavailableError } from "@/lib/ai/retry";
import type { AIProvider, DocumentFile } from "@/lib/ai/types";
import { emptyInvoice } from "@/lib/invoice/schema";

import { ExtractionError } from "./errors";
import { extractInvoice, normalize, parseModelOutput } from "./extract";
import { isEncryptedPdf, isHeic, MAX_FILE_BYTES, readDocumentFile } from "./file";

const PDF: DocumentFile = {
  data: new TextEncoder().encode("%PDF-1.7 test"),
  mimeType: "application/pdf",
};

function modelAnswer(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    isInvoiceOrReceipt: true,
    ...emptyInvoice(),
    supplierName: "Northwind Office Supplies",
    issueDate: "2026-11-02",
    currency: "gbp",
    total: 192,
    ...overrides,
  });
}

/** A fake provider that gives the prepared answers in order. */
function fakeAI(...answers: (string | Error)[]): AIProvider & { calls: number } {
  const ai = {
    calls: 0,
    async extractJSON() {
      const answer = answers[Math.min(ai.calls++, answers.length - 1)];
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  return ai;
}

async function rejectsWith(promise: Promise<unknown>, status: number, message: RegExp) {
  await assert.rejects(promise, (err) => {
    assert.ok(err instanceof ExtractionError);
    assert.equal(err.status, status);
    assert.match(err.message, message);
    return true;
  });
}

describe("extractInvoice", () => {
  test("returns validated, tidied data", async () => {
    const invoice = await extractInvoice(PDF, fakeAI(modelAnswer()));
    assert.equal(invoice.supplierName, "Northwind Office Supplies");
    assert.equal(invoice.currency, "GBP");
    assert.equal("isInvoiceOrReceipt" in invoice, false);
  });

  test("asks again once when the answer is broken, then succeeds", async () => {
    const ai = fakeAI("{ not json", modelAnswer());
    const invoice = await extractInvoice(PDF, ai);
    assert.equal(ai.calls, 2);
    assert.equal(invoice.total, 192);
  });

  test("never shows broken output: fails with a clear message after two bad answers", async () => {
    const ai = fakeAI(modelAnswer({ total: "192.00" }));
    await rejectsWith(extractInvoice(PDF, ai), 502, /couldn't read this document/);
    assert.equal(ai.calls, 2);
  });

  test("rejects documents that are not invoices or receipts", async () => {
    const ai = fakeAI(modelAnswer({ isInvoiceOrReceipt: false }));
    await rejectsWith(extractInvoice(PDF, ai), 422, /doesn't look like an invoice/);
  });

  test("the not-an-invoice message also covers a photo too blurry to read", async () => {
    const ai = fakeAI(modelAnswer({ isInvoiceOrReceipt: false }));
    await rejectsWith(extractInvoice(PDF, ai), 422, /too blurry to read.*sharper/);
  });

  for (const [name, err] of [
    ["an invalid API key (Google answers 400)", Object.assign(new Error("API key not valid. Please pass a valid API key."), { status: 400 })],
    ["401 unauthenticated", Object.assign(new Error("UNAUTHENTICATED"), { status: 401 })],
    ["403 permission denied", Object.assign(new Error("PERMISSION_DENIED"), { status: 403 })],
  ] as const) {
    test(`${name}: a problem on our side, not retryable, the file is not blamed`, async () => {
      const ai = fakeAI(err);
      await assert.rejects(extractInvoice(PDF, ai), (caught) => {
        assert.ok(caught instanceof ExtractionError);
        assert.equal(caught.status, 500);
        assert.equal(caught.retryable, false);
        assert.match(caught.message, /problem on our side/);
        return true;
      });
    });
  }

  test("marks only temporary failures as worth retrying", () => {
    assert.equal(new ExtractionError("busy", 503).retryable, true);
    assert.equal(new ExtractionError("unreliable", 502).retryable, true);
    assert.equal(new ExtractionError("not an invoice", 422).retryable, false);
    assert.equal(new ExtractionError("too large", 413).retryable, false);
    assert.equal(new ExtractionError("wrong type", 415).retryable, false);
    assert.equal(new ExtractionError("quota", 429).retryable, false);
    assert.equal(new ExtractionError("our setup", 500, { retryable: false }).retryable, false);
  });

  test("explains a used-up daily quota", async () => {
    const ai = fakeAI(new AIQuotaError("quota"));
    await rejectsWith(extractInvoice(PDF, ai), 429, /limit for today/);
  });

  test("explains a busy AI service", async () => {
    const ai = fakeAI(new AIUnavailableError("503"));
    await rejectsWith(extractInvoice(PDF, ai), 503, /busy/);
  });

  test("explains a file the model can't open", async () => {
    const ai = fakeAI(Object.assign(new Error("Bad document"), { status: 400 }));
    await rejectsWith(extractInvoice(PDF, ai), 422, /damaged or password-protected/);
  });

  test("says so when the PDF it can't open is password-protected", async () => {
    const locked: DocumentFile = {
      data: new TextEncoder().encode("%PDF-1.7\ntrailer\n<< /Root 1 0 R /Encrypt 5 0 R >>"),
      mimeType: "application/pdf",
    };
    const ai = fakeAI(Object.assign(new Error("Bad document"), { status: 400 }));
    await rejectsWith(extractInvoice(locked, ai), 422, /password-protected\. Please remove/);
  });
});

describe("parseModelOutput", () => {
  test("rejects missing fields and wrong types", () => {
    const { total: _total, ...withoutTotal } = JSON.parse(modelAnswer());
    assert.equal(parseModelOutput(JSON.stringify(withoutTotal)).ok, false);
    assert.equal(parseModelOutput(modelAnswer({ lineItems: [{ description: 1 }] })).ok, false);
    assert.equal(parseModelOutput("").ok, false);
  });
});

describe("normalize", () => {
  test("tidies text, clears placeholders and drops empty lines", () => {
    const invoice = normalize({
      ...emptyInvoice(),
      supplierName: "  Northwind  Office Supplies ",
      supplierAddress: "12 Harbour Street\nBristol\n BS1 4XX",
      supplierTaxId: "N/A",
      currency: "€",
      lineItems: [
        { description: " Desk lamp ", quantity: 2, unitPrice: 39.99, lineTotal: 79.98 },
        { description: "", quantity: null, unitPrice: null, lineTotal: null },
      ],
    });
    assert.equal(invoice.supplierName, "Northwind Office Supplies");
    assert.equal(invoice.supplierAddress, "12 Harbour Street, Bristol, BS1 4XX");
    assert.equal(invoice.supplierTaxId, "");
    assert.equal(invoice.currency, ""); // a symbol is not a currency code
    assert.deepEqual(invoice.lineItems.map((l) => l.description), ["Desk lamp"]);
  });
});

describe("normalize: tax rates and other charges", () => {
  test("keeps a 0% base only next to a 0% rate", () => {
    const base = { ...emptyInvoice(), zeroRateBase: 12 };
    assert.equal(normalize({ ...base, taxRates: [0, 20] }).zeroRateBase, 12);
    assert.equal(normalize({ ...base, taxRates: [20] }).zeroRateBase, null);
  });

  test("keeps other charges as read", () => {
    assert.equal(normalize({ ...emptyInvoice(), otherCharges: 0.25 }).otherCharges, 0.25);
  });
});

describe("what the AI is told", () => {
  async function instructionsSent(): Promise<{ instructions: string; schema: string }> {
    let sent = { instructions: "", schema: "" };
    const ai: AIProvider = {
      async extractJSON({ instructions, jsonSchema }) {
        sent = { instructions, schema: JSON.stringify(jsonSchema) };
        return modelAnswer();
      },
    };
    await extractInvoice(PDF, ai);
    return sent;
  }

  test("tax rates are percentages, never a base or an amount", async () => {
    const { instructions, schema } = await instructionsSent();
    assert.match(instructions, /Tax rates are percentages/);
    assert.match(instructions, /never put a base or a tax amount/);
    assert.match(schema, /Never a base or tax amount/);
  });

  test("never to compute an amount that is not printed (a subtotal of total minus tax)", async () => {
    const { instructions, schema } = await instructionsSent();
    assert.match(instructions, /Never compute an amount that is not printed/);
    assert.match(instructions, /that field is null, even when it could be worked out from other amounts/);
    assert.match(instructions, /total minus tax/);
    // The field descriptions say the same for the subtotal and the tax amount.
    assert.match(schema, /Total before tax as printed; null if not printed/);
    assert.match(schema, /Total tax amount across all rates; null if not printed/);
  });

  test("a server or cashier on a ticket is not the customer", async () => {
    const { instructions, schema } = await instructionsSent();
    assert.match(instructions, /TO Malak/);
    assert.match(instructions, /is not the customer/);
    assert.match(schema, /Not the cashier or server/);
  });

  test("tax included is 'of which', and other charges have their own field", async () => {
    const { instructions, schema } = await instructionsSent();
    assert.match(instructions, /it is not added to the total/);
    assert.match(instructions, /droit de timbre/);
    // A shipping row in the item table stays a line item (seen in the eval).
    assert.match(instructions, /printed as a row of the line items .* stays a line item/);
    assert.match(schema, /"otherCharges"/);
    assert.match(schema, /"zeroRateBase"/);
  });

  test("an answer without the new fields (older model output) still reads, as null", async () => {
    const { otherCharges: _o, zeroRateBase: _z, ...older } = JSON.parse(modelAnswer());
    const invoice = await extractInvoice(PDF, fakeAI(JSON.stringify(older)));
    assert.equal(invoice.otherCharges, null);
    assert.equal(invoice.zeroRateBase, null);
  });
});

describe("readDocumentFile", () => {
  const bytes = (...values: number[]) => new Uint8Array(values);

  test("detects the real type from the file's first bytes", () => {
    assert.equal(readDocumentFile(PDF.data).mimeType, "application/pdf");
    assert.equal(readDocumentFile(bytes(0xff, 0xd8, 0xff, 0xe0)).mimeType, "image/jpeg");
    assert.equal(
      readDocumentFile(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)).mimeType,
      "image/png",
    );
  });

  test("rejects empty, too large and unsupported files", () => {
    assert.throws(() => readDocumentFile(bytes()), /empty/);
    const large = new Uint8Array(MAX_FILE_BYTES + 1);
    large.set(PDF.data);
    assert.throws(() => readDocumentFile(large), /larger than 4 MB/);
    // A WebP image ("RIFF....WEBP") renamed to .png
    assert.throws(
      () => readDocumentFile(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ")),
      /Only PDF, JPG and PNG/,
    );
  });

  test("explains iPhone HEIC photos", () => {
    const heic = new TextEncoder().encode("\0\0\0\x18ftypheic\0\0\0\0mif1heic");
    assert.equal(isHeic(heic), true);
    assert.throws(() => readDocumentFile(heic), /HEIC photos \(the iPhone default\)/);
    assert.equal(isHeic(PDF.data), false);
  });

  test("recognises password-protected PDFs", () => {
    const encrypted = new TextEncoder().encode("%PDF-1.7 ... /Encrypt 9 0 R");
    assert.equal(isEncryptedPdf({ data: encrypted, mimeType: "application/pdf" }), true);
    assert.equal(isEncryptedPdf(PDF), false);
  });
});

describe("accented text (French, Spanish, German)", () => {
  const LINES = [
    "Plateau repas « Saison » (entrée, plat, dessert)",
    "Vin rouge Côtes-du-Rhône 75 cl",
    "Jalapeños para el señor Muñoz, ¿algo más? ¡Sí!",
    "Größe Müller, Äpfel und Öl, Übergröße",
  ];

  function accentedAnswer(descriptions: string[]) {
    return modelAnswer({
      supplierName: "Maison Fournier Traiteur — Pâtisserie",
      supplierAddress: "Königstraße 12, 70173 Stuttgart",
      customerName: "Peña & Señora Ibáñez",
      lineItems: descriptions.map((description) => ({
        description,
        quantity: 1,
        unitPrice: 1,
        lineTotal: 1,
      })),
    });
  }

  test("keeps every character exactly as the model read it", async () => {
    const invoice = await extractInvoice(PDF, fakeAI(accentedAnswer(LINES)));
    assert.deepEqual(
      invoice.lineItems.map((line) => line.description),
      LINES,
    );
    assert.equal(invoice.supplierName, "Maison Fournier Traiteur — Pâtisserie");
    assert.equal(invoice.supplierAddress, "Königstraße 12, 70173 Stuttgart");
    assert.equal(invoice.customerName, "Peña & Señora Ibáñez");
  });

  test("joins letters and separate accent marks into one character", async () => {
    const decomposed = LINES.map((line) => line.normalize("NFD"));
    assert.notDeepEqual(decomposed, LINES); // the test input really is different

    const invoice = await extractInvoice(PDF, fakeAI(accentedAnswer(decomposed)));
    assert.deepEqual(
      invoice.lineItems.map((line) => line.description),
      LINES,
    );
  });

  test("asks again instead of showing characters lost on the way", async () => {
    const broken = accentedAnswer(["Plateau repas (entr�e, plat, dessert)"]);
    const ai = fakeAI(broken, accentedAnswer(LINES));
    const invoice = await extractInvoice(PDF, ai);
    assert.equal(ai.calls, 2);
    assert.equal(invoice.lineItems[0].description, LINES[0]);
  });

  test("never shows them, even when every answer has them", async () => {
    const broken = accentedAnswer(["Vin rouge C�tes-du-Rh�ne"]);
    await rejectsWith(extractInvoice(PDF, fakeAI(broken)), 502, /couldn't read/);
  });
});
