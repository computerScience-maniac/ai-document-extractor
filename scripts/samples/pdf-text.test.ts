import assert from "node:assert/strict";
import { test } from "node:test";

import { PDFDict, PDFDocument, PDFName } from "pdf-lib";

import { newDocument, type FontFamily } from "./render-pdf";

/**
 * The sample PDFs must read back as the exact text they print. With the old
 * non-embedded standard fonts, some readers turned "entrée" into "entr�e".
 */
const LINES = [
  "Plateau repas « Saison » (entrée, plat, dessert) · Côtes-du-Rhône · 682,14 €",
  "Jalapeños para el señor Muñoz · ¿Factura? ¡Sí! · Cañón",
  "Größe Müller Straße · Äpfel, Öl, Übergröße",
];

/** Names of the fonts that lack a glyph-to-Unicode map (a ToUnicode CMap). */
async function fontsWithoutUnicodeMap(bytes: Uint8Array): Promise<string[]> {
  const pdf = await PDFDocument.load(bytes);
  const missing: string[] = [];
  for (const [, object] of pdf.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue;
    if (object.get(PDFName.of("Type")) !== PDFName.of("Font")) continue;
    // Descendant fonts are described by the top-level font that uses them.
    if (object.get(PDFName.of("Subtype")) === PDFName.of("CIDFontType2")) continue;
    if (!object.has(PDFName.of("ToUnicode"))) {
      missing.push(String(object.get(PDFName.of("BaseFont"))));
    }
  }
  return missing;
}

async function readBackText(bytes: Uint8Array): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: bytes, verbosity: 0 }).promise;
  const content = await (await doc.getPage(1)).getTextContent();
  return content.items
    .map((item) => ("str" in item ? item.str : ""))
    .filter((text) => text.trim() !== "");
}

for (const family of ["sans", "serif"] satisfies FontFamily[]) {
  test(`${family} PDFs keep French, Spanish and German accents in their text layer`, async () => {
    const { pdf, canvas } = await newDocument(family);
    LINES.forEach((line, i) => canvas.text(line, 40, 40 + i * 20));
    LINES.forEach((line, i) => canvas.text(line, 40, 120 + i * 20, { font: canvas.bold }));

    const bytes = await pdf.save();
    assert.deepEqual(await fontsWithoutUnicodeMap(bytes), []);
    assert.deepEqual(await readBackText(bytes), [...LINES, ...LINES]);
  });
}

test("every generated sample PDF maps its fonts back to Unicode", async () => {
  const { readFile, readdir } = await import("node:fs/promises");
  const dir = "public/samples";
  const files = (await readdir(dir)).filter((name) => name.endsWith(".pdf"));
  assert.ok(files.length >= 3);
  for (const name of files) {
    const missing = await fontsWithoutUnicodeMap(new Uint8Array(await readFile(`${dir}/${name}`)));
    assert.deepEqual(missing, [], `${name} has fonts without a Unicode map`);
  }
});
