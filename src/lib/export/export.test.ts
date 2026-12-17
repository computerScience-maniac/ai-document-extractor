import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { strFromU8, unzipSync } from "fflate";

import { emptyInvoice, type Invoice } from "@/lib/invoice/schema";

import { csvStyleFor, toCsv } from "./csv";
import { buildExport, toJson } from "./files";
import { invoicesTable, lineItemsTable, type ExportDocument } from "./table";
import { columnLetter, excelDate, toXlsx } from "./xlsx";

function invoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    ...emptyInvoice(),
    supplierName: "Maison Fournier Traiteur",
    supplierAddress: "8 rue des Tanneurs, 69002 Lyon",
    documentNumber: "F-2026-0412",
    issueDate: "2026-10-28",
    dueDate: "2026-11-27",
    currency: "EUR",
    lineItems: [
      { description: "Plateau repas « Saison » (entrée, plat, dessert)", quantity: 18, unitPrice: 19.5, lineTotal: 351 },
      { description: "Vin rouge Côtes-du-Rhône", quantity: 4, unitPrice: 12.9, lineTotal: 51.6 },
    ],
    subtotal: 402.6,
    taxRates: [10, 20],
    taxAmount: 45.42,
    total: 448.02,
    ...overrides,
  };
}

const catering: ExportDocument = {
  name: "Maison Fournier Traiteur – 2026-10-28",
  fileName: "catering-invoice.pdf",
  invoice: invoice(),
};
const withTypo: ExportDocument = {
  name: "web-studio.pdf",
  fileName: "web-studio.pdf",
  invoice: invoice({ documentNumber: "1043", supplierName: "Copperline Web Studio LLC", total: 500 }),
};

function unzipXlsx(bytes: Uint8Array): Record<string, string> {
  return Object.fromEntries(
    Object.entries(unzipSync(bytes)).map(([path, data]) => [path, strFromU8(data)]),
  );
}

describe("tables", () => {
  test("one row per document, with the result of the checks", () => {
    const table = invoicesTable([catering, withTypo]);
    const at = (header: string) => table.columns.findIndex((c) => c.header === header);
    assert.equal(table.rows.length, 2);
    assert.equal(table.rows[0][at("Total")], 448.02);
    assert.equal(table.rows[0][at("Tax rates (%)")], "10, 20");
    assert.equal(table.rows[0][at("Checks")], "All checks passed");
    assert.equal(table.rows[1][at("Checks")], "1 issue to review");
    assert.match(String(table.rows[1][at("Issues")]), /total says 500\.00/);
  });

  test("one row per line item, linked to its document", () => {
    const table = lineItemsTable([catering, withTypo]);
    assert.equal(table.rows.length, 4);
    assert.deepEqual(table.rows[1].slice(0, 6), [
      "Maison Fournier Traiteur – 2026-10-28",
      "F-2026-0412",
      "Maison Fournier Traiteur",
      2,
      "Vin rouge Côtes-du-Rhône",
      4,
    ]);
  });
});

describe("CSV", () => {
  test("starts with a byte order mark so Excel shows accents", () => {
    const csv = toCsv(lineItemsTable([catering]));
    assert.ok(csv.startsWith("﻿"));
    assert.match(csv, /Côtes-du-Rhône/);
  });

  test("quotes fields with commas, quotes and line breaks", () => {
    const csv = toCsv({
      name: "t",
      columns: [{ header: "A", type: "text" }, { header: "B", type: "amount" }],
      rows: [['Paper, A4 "premium"\nbox', 12.5], [null, -3]],
    });
    assert.equal(csv, '﻿A,B\r\n"Paper, A4 ""premium""\nbox",12.5\r\n,-3\r\n');
  });

  test("uses semicolons and decimal commas where Excel expects them", () => {
    const csv = toCsv(
      {
        name: "t",
        columns: [{ header: "A", type: "text" }, { header: "B", type: "amount" }],
        rows: [["Plateau; repas", 1234.5], ["Vin, rouge", -3]],
      },
      csvStyleFor("fr-FR"),
    );
    assert.equal(csv, '﻿A;B\r\n"Plateau; repas";1234,5\r\nVin, rouge;-3\r\n');
  });

  test("picks the style from the visitor's number format", () => {
    for (const locale of ["fr-FR", "de-DE", "es-ES", "nl-NL", "pt-BR"]) {
      assert.deepEqual(csvStyleFor(locale), { separator: ";", decimal: "," }, locale);
    }
    for (const locale of ["en-US", "en-GB", "en-IN", "ja-JP", "not a locale", undefined]) {
      assert.deepEqual(csvStyleFor(locale), { separator: ",", decimal: "." }, String(locale));
    }
  });

  test("text from a document can never run as a formula", () => {
    const evil = invoice({ supplierName: '=HYPERLINK("http://evil.example","Click")' });
    const csv = toCsv(invoicesTable([{ name: "x", fileName: "x.pdf", invoice: evil }]));
    assert.match(csv, /"'=HYPERLINK/);
    // Negative amounts are numbers, not text, and stay as they are.
    assert.match(toCsv(lineItemsTable([{ name: "x", fileName: "x.pdf", invoice: invoice({ lineItems: [{ description: "Discount", quantity: 1, unitPrice: -10, lineTotal: -10 }] }) }])), /,-10,-10,/);
  });
});

describe("document names and other charges", () => {
  const stamped: ExportDocument = {
    name: "Marché Atlas – 2026-12-14",
    fileName: "IMG_4512.jpg",
    invoice: invoice({
      supplierName: "Marché Atlas",
      lineItems: [{ description: "Lait 1L", quantity: 2, unitPrice: 3.9, lineTotal: 7.8 }],
      pricesIncludeTax: true,
      subtotal: 7.8,
      taxRates: [0, 20],
      zeroRateBase: 0,
      taxAmount: 1.3,
      otherCharges: 0.03,
      total: 7.83,
    }),
  };

  test("the invoices table names each document, keeps its file, and has other charges", () => {
    const table = invoicesTable([stamped]);
    const at = (header: string) => table.columns.findIndex((c) => c.header === header);
    assert.equal(table.rows[0][at("Document")], "Marché Atlas – 2026-12-14");
    assert.equal(table.rows[0][at("File")], "IMG_4512.jpg");
    assert.equal(table.rows[0][at("Other charges")], 0.03);
    assert.equal(table.rows[0][at("Base at 0%")], 0);
    assert.equal(table.columns[at("Other charges")].type, "amount");
    assert.equal(table.rows[0][at("Checks")], "All checks passed");
  });

  test("line items are linked to the document by its name", () => {
    const table = lineItemsTable([stamped]);
    assert.equal(table.columns[0].header, "Document");
    assert.equal(table.rows[0][0], "Marché Atlas – 2026-12-14");
  });

  test("CSV, Excel and JSON all carry the name and the other charges", () => {
    const csv = toCsv(invoicesTable([stamped]));
    assert.match(csv.split("\r\n")[0], /^\uFEFFDocument,File,.*,Other charges,Total,/);
    assert.match(csv, /Marché Atlas – 2026-12-14,IMG_4512\.jpg,/);
    const sheet = unzipXlsx(toXlsx([invoicesTable([stamped])]))["xl/worksheets/sheet1.xml"];
    assert.match(sheet, /Marché Atlas – 2026-12-14/);
    assert.match(sheet, /<c r="P2" s="3"><v>0.03<\/v><\/c>/); // Other charges
    const json = JSON.parse(toJson([stamped]));
    assert.equal(json.name, "Marché Atlas – 2026-12-14");
    assert.equal(json.otherCharges, 0.03);
  });
});

describe("Excel", () => {
  const files = unzipXlsx(toXlsx([invoicesTable([catering, withTypo]), lineItemsTable([catering, withTypo])]));

  test("contains a workbook with two sheets", () => {
    for (const part of ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]) {
      assert.ok(files[part], `missing ${part}`);
    }
    assert.match(files["xl/workbook.xml"], /<sheet name="Invoices" sheetId="1" r:id="rId1"\/><sheet name="Line items" sheetId="2" r:id="rId2"\/>/);
  });

  test("writes amounts as numbers and dates as real dates", () => {
    const sheet = files["xl/worksheets/sheet1.xml"];
    assert.match(sheet, /<c r="Q2" s="3"><v>448.02<\/v><\/c>/); // Total, formatted 1,234.50
    assert.match(sheet, new RegExp(`<c r="E2" s="2"><v>${excelDate("2026-10-28")}</v></c>`));
    assert.match(sheet, /<c r="R2" t="b"><v>0<\/v><\/c>/); // prices include tax: FALSE
  });

  test("keeps accents and escapes XML", () => {
    const sheet = unzipXlsx(
      toXlsx([lineItemsTable([{ name: "a&b <test>", fileName: "a&b <test>.pdf", invoice: invoice() }])]),
    )["xl/worksheets/sheet1.xml"];
    assert.match(sheet, /Plateau repas « Saison » \(entrée, plat, dessert\)/);
    assert.match(sheet, /a&amp;b &lt;test&gt;/);
  });

  test("an invalid date stays as text instead of being dropped", () => {
    const sheet = unzipXlsx(toXlsx([invoicesTable([{ name: "x", fileName: "x.pdf", invoice: invoice({ issueDate: "2026-02-30" }) }])]))["xl/worksheets/sheet1.xml"];
    assert.match(sheet, /<c r="E2" t="inlineStr" s="0"><is><t xml:space="preserve">2026-02-30<\/t>/);
  });

  test("cuts text to Excel's 32,767 characters per cell, which it refuses to open otherwise", () => {
    const long = invoice({ lineItems: [{ description: "x".repeat(40_000), quantity: 1, unitPrice: 1, lineTotal: 1 }] });
    const sheet = unzipXlsx(toXlsx([lineItemsTable([{ name: "x", fileName: "x.pdf", invoice: long }])]))["xl/worksheets/sheet1.xml"];
    const cell = /<c r="E2"[^>]*><is><t xml:space="preserve">([^<]*)<\/t>/.exec(sheet)?.[1] ?? "";
    assert.equal(cell.length, 32_767);
    assert.ok(cell.endsWith("…"));
    // The CSV keeps to the same limit per cell.
    const csvRow = toCsv(lineItemsTable([{ name: "x", fileName: "x.pdf", invoice: long }])).split("\r\n")[1];
    assert.equal(csvRow.split(",")[4].length, 32_767);
  });

  test("never cuts an emoji or other character in half at the limit", () => {
    const text = "x".repeat(32_765) + "😀😀";
    const sheet = unzipXlsx(toXlsx([lineItemsTable([{ name: "x", fileName: "x.pdf", invoice: invoice({ lineItems: [{ description: text, quantity: 1, unitPrice: 1, lineTotal: 1 }] }) }])]))["xl/worksheets/sheet1.xml"];
    assert.doesNotMatch(sheet, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  test("leaves out characters XML forbids, which would make Excel repair the file", () => {
    const sheet = unzipXlsx(toXlsx([invoicesTable([{ name: "x", fileName: "x.pdf", invoice: invoice({ supplierName: "A\u0001B￾C\uD800D" }) }])]))["xl/worksheets/sheet1.xml"];
    assert.match(sheet, /<t xml:space="preserve">ABCD<\/t>/);
  });

  test("a number that is not finite is left empty, and dates before 1900 stay as text", () => {
    const sheet = unzipXlsx(toXlsx([invoicesTable([{ name: "x", fileName: "x.pdf", invoice: invoice({ total: Infinity, subtotal: NaN, issueDate: "1899-12-31" }) }])]))["xl/worksheets/sheet1.xml"];
    assert.doesNotMatch(sheet, /<v>(Infinity|NaN)<\/v>/);
    assert.match(sheet, /<c r="E2" t="inlineStr" s="0"><is><t xml:space="preserve">1899-12-31<\/t>/);
  });

  test("counts dates and columns like Excel", () => {
    assert.equal(excelDate("1900-03-01"), 61);
    assert.equal(excelDate("2026-01-01"), 46023);
    assert.deepEqual([0, 25, 26, 27, 701].map(columnLetter), ["A", "Z", "AA", "AB", "ZZ"]);
  });
});

describe("files", () => {
  const today = new Date("2026-12-13T10:00:00Z");

  test("names a single document after its name in the app", () => {
    assert.equal(buildExport([catering], "xlsx", { today }).name, "Maison-Fournier-Traiteur-2026-10-28.xlsx");
    assert.equal(buildExport([catering], "csv-lines", { today }).name, "Maison-Fournier-Traiteur-2026-10-28-line-items.csv");
    // A name that is still the file name loses its extension.
    assert.equal(buildExport([withTypo], "xlsx", { today }).name, "web-studio.xlsx");
  });

  test("names several documents after the day", () => {
    assert.equal(buildExport([catering, withTypo], "csv-invoices", { today }).name, "invoices-2026-12-13-invoices.csv");
  });

  test("JSON: one object for one document, a list for several, with the checks", () => {
    const one = JSON.parse(toJson([catering]));
    assert.equal(one.name, "Maison Fournier Traiteur – 2026-10-28");
    assert.equal(one.fileName, "catering-invoice.pdf");
    assert.equal(one.otherCharges, null);
    assert.equal(one.checks.passed, true);
    const many = JSON.parse(toJson([catering, withTypo]));
    assert.equal(many.length, 2);
    assert.equal(many[1].checks.issues[0].check, "total-math");
  });
});
