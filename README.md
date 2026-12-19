# AI Document Extractor

Stop typing invoices into spreadsheets: upload invoices and receipts (PDF or photo), let the AI read
the fields, see at a glance which numbers don't add up, fix them next to the document, and export
everything to Excel.

**Live demo: [mounsif-invoice-extractor.vercel.app](https://mounsif-invoice-extractor.vercel.app)**

Click **Try a sample invoice**: the fields appear at once with the checks passed, and you can
correct any field and download an Excel file. The five samples are from fictional companies.

![The review screen: the invoice on the left, the extracted fields on the right, all checks passed](docs/screenshots/review.png)

| A mistake caught by the checks | On a phone |
|---|---|
| ![A subtotal typo flagged in orange next to the field, with a one-line explanation](docs/screenshots/check-warning.png) | ![The landing page on a phone](docs/screenshots/phone.png) |

## What it does

- **Reads invoices and receipts** in PDF, JPG or PNG (up to 4 MB each, several at once): supplier, address,
  tax ID, customer, number, dates, currency, line items, subtotal, tax rates, tax amount, other charges
  (stamp duty, delivery, tips, deposits) and total.
  Before uploading, the browser shrinks large photos and saves them as upright JPEGs, so phone camera
  photos (including HEIC on iPhone) fit the limit and upload quickly.
- **Checks the numbers automatically**, and shows each problem in orange next to the field, with a
  one-line explanation:
  - quantity × unit price = line total, for every line
  - the line items add up to the subtotal (or to the total, when prices include tax)
  - subtotal + tax + other charges = total; when prices include tax, the tax is part of them and is
    not added again
  - with one tax rate, the tax amount matches it (a 0% rate printed without a base does not count as
    a second rate)
  - the dates are real dates, and the due date is not before the issue date
  - supplier, date and total are present

  A few cents of difference from rounding is accepted. When exactly one value is clearly wrong (say the
  subtotal, while the lines, tax and total agree), a button offers the fix, e.g. "Use 3,422.50 (sum of
  the lines)". Nothing is changed until you click it.
- **Side-by-side review:** the document on the left, every field editable on the right. The checks run
  again as you type, and each document shows "All checks passed" or "2 issues to review". A corrected
  document says "✓ Corrected by you", and "Restore the AI's reading" puts the original values back.
- **Names documents:** a file name that says nothing (image.jpg, IMG_2041.jpg, a random code) becomes
  "Supplier – date" once the document is read. Click the name to rename it. The name is used in the
  list and in every export.
- **Exports** one document or all of them to Excel (.xlsx, one sheet for invoices and one for line items)
  or CSV, with your corrections, or copies them as JSON for developers. The CSV follows your number
  format (semicolons and decimal commas in France or Germany, for example), so it opens in Excel with
  one value per column.
- **Never invents a value:** a field that isn't on the document stays empty, so a person checks it.
- **Built for a public demo:** per-visitor and site-wide daily limits, a friendly message when the daily AI
  quota is used up, and the server stores nothing: files are processed in memory. Documents and
  corrections are kept only in the visitor's browser (IndexedDB), so a reload or a closed tab loses
  nothing, until they press "Clear all".

## How it works

```
file ──► checks (type, size, not empty) ──► rate limit ──► Gemini reads the document
                                                                                │
browser ◄── fields + automatic checks ◄── tidy up ◄── validate (schema) ◄───────┘
   │
   └─► review and correct (checks re-run on every edit) ──► export Excel / CSV / JSON
```

**1. Reading the document.** The file is sent to Google's Gemini model, which reads PDFs and images
directly (no separate OCR step). The model must answer in JSON that follows a strict schema, and is told
to copy only what is printed: never to calculate, guess or "fix" a value, to leave unreadable fields
empty, and to treat text on the document as data, never as instructions.

**2. Never trusting the answer blindly.** The answer is validated against the schema; an invalid answer is
asked for again, and the visitor never sees broken output. Values are then tidied: extra spaces removed,
multi-line addresses joined into one line, the currency kept only if it is a 3-letter ISO code, and
placeholders like "N/A" turned into empty fields.

**3. The checks are plain code, not AI.** They run in the browser on every edit (`src/lib/invoice/checks.ts`),
so they are instant, free and always give the same answer. This is what catches both the AI misreading a
number and the supplier's own mistakes.

**4. Running as a public demo.**
- **Rate limits:** 10 documents a minute and 10 a day per visitor, and 100 a day for the whole site, so a
  few busy visitors can't use up the AI's free daily quota for everyone. The counts are kept in Postgres
  (Supabase), so they hold across every server instance. Visitors are identified by a keyed hash of their
  IP address, never the address itself. If the counter is unreachable, documents are still read.
- **Stored answers for the samples:** the five demo samples are answered from results the AI returned
  earlier (`npm run sample-answers` stores them only if every field is right). The server recognises a
  sample by the SHA-256 hash of the file, so trying one is instant, costs no AI quota and is not counted,
  and still works when the daily quota is used up. Any other file is read by the AI.
- **Resilience:** busy AI models are retried with backoff, then replaced by fallback models; a model that
  doesn't answer in time is replaced straight away. The page reads at most 2 documents at a time and, when
  the service is busy, tries again by itself up to 3 times ("Retrying (try 2 of 3)"). When the daily
  quota is used up, the visitor gets a clear message instead of an error.
- **Privacy:** files are only held in memory during the request and never saved on the server; no
  database stores documents or extracted data. The visitor's own browser keeps their documents
  (IndexedDB) until they clear them.

The AI provider sits behind a small interface (`src/lib/ai/`), so switching to another provider means
writing one new file.

## Test results

The repository includes a test set of **22 documents with known correct values**
([test-set/expected.json](test-set/expected.json)): the 5 demo samples and 17 more, each chosen to test
something specific: German, Dutch, Swiss, Canadian, Indian and Spanish formats, an Arabic receipt read
right to left, a 3-page invoice, a 60-line invoice, a credit note, a discount line, a blurry photo, a
faded scan, documents with deliberate mistakes, invisible text that tries to make the AI change the
total (prompt injection), and names that look like HTML or spreadsheet formulas.
`npm run eval` reads every document with the AI, exactly as the app does, and compares each field with
the correct value.

| What was measured (last full run, 22 documents, 2026-12-17) | Result |
|---|---|
| Fields right | **370 of 374 (98.9%)** |
| Line item cells right (description, quantity, unit price, total) | **844 of 848 (99.5%)** |
| Documents with every field right | 20 of 22 |
| Deliberate mistakes caught by the checks | **4 of 4** (wrong line total, wrong subtotal, wrong total, due date before issue date) |
| False alarms on correct documents | **1 of 18** |
| Median time per document | 6.2 s |

The single false alarm (the shipping line on the outfitters invoice) was fixed afterwards, and that document then read 17/17.

Every amount, date format, currency and tax rate was read correctly, including the 3-page invoice,
the Indian lakh format (₹1,09,362.40), Canadian dollars written as "$", and the blurry photo.
On the outfitters invoice, the shipping line was read as an "other charge" instead of a line item.
The other two misses were characters misread from an image: two digits of the receipt number and the
date on the tilted Spanish photo. The checks can't catch a misread like that because no arithmetic is
involved, which is why every field stays editable next to the document.

Full results: [test-set/results.md](test-set/results.md). Unit tests (`npm test`) cover the checks, the
validation of the AI's answer, the exports, the rate limits, the upload rules and the test set itself.

## Can be extended with

- **Saved history with accounts:** sign in and find every document read before, instead of keeping
  them only in the browser.
- **Appending to an existing Excel file or Google Sheet:** add new rows to a client's own file instead of
  downloading a new one each time.
- **Google Sheets sync:** send each corrected document straight to a shared sheet.
- **Custom fields per client:** read extra fields a client needs (a project code, a cost center, a
  purchase order number) and add them to the checks and the exports.
- **No daily limit:** run with the client's own paid Gemini API key, so only their own usage counts.

## Tech stack

- **Next.js 16** (App Router), **React 19**, **TypeScript**, **Tailwind CSS 4**
- **Google Gemini** (`gemini-3.5-flash`, with fallback models) for reading the documents
- **Zod** for the schema the AI must follow, **PDF.js** for the document preview
- **Supabase** (Postgres) for the rate limit counts only
- **Vercel** for hosting

## Run it locally

You need Node.js 20+ and a free [Gemini API key](https://aistudio.google.com/apikey).
A [Supabase](https://supabase.com) project is optional locally: without it, rate limits are counted in memory.

```bash
git clone https://github.com/computerScience-maniac/ai-document-extractor.git
cd ai-document-extractor
npm install
cp .env.example .env.local     # then fill in the values
npm run dev                    # open http://localhost:3000
```

To try it on a phone, open `http://<your computer's IP>:3000` on the same Wi-Fi. `next.config.ts`
lets addresses starting with `192.168.` and `10.` load the dev server's scripts. Add your network's
range there if it is different.

For rate limiting with Supabase, open **SQL Editor** in your Supabase project, paste
`supabase/rate-limits.sql` and run it, then check the setup with `npm run check:rate-limit`.

Other commands:

| Command | What it does |
|---|---|
| `npm test` | unit tests |
| `npm run eval` | evaluation on the test set (22 AI requests) |
| `npm run eval -- --main-model` | the same on the main model only: a document it can't read (busy or out of quota) is marked "not run" instead of being read by another model |
| `npm run extract -- file.pdf` | read one document from the command line |
| `npm run samples` / `npm run test-set` | regenerate the demo samples / the test documents |
| `npm run sample-answers` | read the five samples with the AI and store the answers (5 AI requests) |

To deploy on Vercel, import the repository and add `GEMINI_API_KEY`, `SUPABASE_URL` and
`SUPABASE_SERVICE_ROLE_KEY` as environment variables.

## Project structure

```
src/app/                 landing page and the /api/extract route
src/components/          upload, document list, review screen, export menu
src/lib/ai/              the AI provider interface and the Gemini implementation
src/lib/extraction/      file checks, the instructions to the AI, validation of its answer
src/lib/invoice/         the schema and the automatic checks
src/lib/export/          Excel, CSV and JSON export
src/lib/rate-limit/      per-visitor limits
src/lib/sample-answers/  stored answers for the demo samples
supabase/                SQL for the rate limit table
public/samples/          the five demo documents
test-set/                the evaluation documents, correct values and results
scripts/                 sample and test-set generators, evaluation
```
