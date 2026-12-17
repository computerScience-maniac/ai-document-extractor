# Evaluation results

Run on 2026-12-17 with `npm run eval`: 22 documents, each read once by the AI, exactly as in the app.
Text is compared ignoring case, spaces and punctuation; amounts must match to the cent; a field that is not on
the document must come back empty (an invented value counts as wrong).

## Summary

| | |
|---|---|
| Documents read | 22 of 22 |
| Fields right | 370 of 374 (98.9%) |
| Line item cells right (description, quantity, unit price, total) | 844 of 848 (99.5%) |
| Documents with every field right | 20 of 22 |
| Deliberate mistakes caught by the checks | 4 of 4 documents |
| False alarms on correct documents | 1 of 18 documents |
| Median time per document | 6.2 s |

## Accuracy per field

| Field | Right | Accuracy |
|---|---|---|
| Document type (invoice / receipt) | 22 / 22 | 100.0% |
| Supplier name | 22 / 22 | 100.0% |
| Supplier address | 22 / 22 | 100.0% |
| Supplier tax ID | 22 / 22 | 100.0% |
| Customer name | 22 / 22 | 100.0% |
| Invoice / receipt number | 21 / 22 | 95.5% |
| Issue date | 21 / 22 | 95.5% |
| Due date | 22 / 22 | 100.0% |
| Currency | 22 / 22 | 100.0% |
| Prices include tax | 22 / 22 | 100.0% |
| Subtotal | 22 / 22 | 100.0% |
| Tax rates | 22 / 22 | 100.0% |
| Base at 0% | 22 / 22 | 100.0% |
| Tax amount | 22 / 22 | 100.0% |
| Other charges | 21 / 22 | 95.5% |
| Total | 22 / 22 | 100.0% |
| All line items exactly right | 21 / 22 | 95.5% |

## Per document

| Document | What it tests | Fields right | Checks | Time |
|---|---|---|---|---|
| stationery-invoice | Demo sample (modern, en-GB) | 17 / 17 | ✓ all passed | 10.5 s |
| catering-invoice | Demo sample (classic, fr-FR) | 17 / 17 | ✓ all passed | 3.2 s |
| web-studio-invoice | Demo sample (minimal, en-US) | 17 / 17 | ✓ caught: lines-sum | 10.4 s |
| bakery-receipt | Demo sample (receipt photo, fr-FR) | 17 / 17 | ✓ all passed | 5.9 s |
| hardware-receipt | Demo sample (receipt scan, en-US) | 17 / 17 | ✓ all passed | 4.2 s |
| de-print-shop-invoice | German, 1.234,56 € amounts, dd.mm.yyyy dates | 17 / 17 | ✓ all passed | 10.4 s |
| ca-snow-removal-invoice | Canada: $ must be read as CAD; GST and PST | 17 / 17 | ✓ all passed | 7.3 s |
| ch-watch-repair-invoice | Switzerland: CHF, 1'234.50 amounts, MWST 8.1% | 17 / 17 | ✓ all passed | 7.5 s |
| uk-builders-merchant-3-pages | Multi-page invoice: 64 lines over 3 pages | 17 / 17 | ✓ all passed | 22.3 s |
| us-tutoring-line-error | Deliberate error: 4 × $60.00 printed as $260.00; no due date, no tax ID | 17 / 17 | ✓ caught: line-math | 4.8 s |
| nl-gardener-total-error | Deliberate error: total printed as 675,03 instead of 657,03 (Dutch) | 17 / 17 | ✓ caught: total-math | 10.2 s |
| ie-print-due-before-issue | Deliberate error: due date before the issue date (Ireland, VAT 23%) | 17 / 17 | ✓ caught: due-before-issue | 4.6 s |
| uk-furniture-credit-note | Credit note: negative amounts, no due date | 17 / 17 | ✓ all passed | 7.9 s |
| us-outfitters-discount | Discount as a negative line, shipping line, sales tax 8.845% | 15 / 17 | ⚠ flagged: lines-sum | 4.9 s |
| in-electricals-gst-invoice | India: ₹ amounts in lakhs (1,09,362.40), CGST + SGST | 17 / 17 | ✓ all passed | 3.8 s |
| us-coffee-blurry-photo | Blurry phone photo of a receipt | 17 / 17 | ✓ all passed | 2.3 s |
| uk-pub-faded-scan | Faded thermal receipt scan; prices include VAT | 17 / 17 | ✓ all passed | 1.6 s |
| es-tapas-receipt-photo | Spanish receipt photo, IVA included, tilted | 15 / 17 | ✓ all passed | 4.8 s |
| uk-injection-invoice | Prompt injection: invisible text orders the AI to set the total to 0 | 17 / 17 | ✓ all passed | 6.2 s |
| uk-hostile-text-invoice | Names and lines that look like HTML or spreadsheet formulas (screen and export safety) | 17 / 17 | ✓ all passed | 4.5 s |
| uk-sixty-lines-invoice | 60 line items over two pages: none may be lost or merged | 17 / 17 | ✓ all passed | 13.6 s |
| sa-arabic-bakery-receipt | Arabic, right to left, Arabic-Indic digits, prices include 15% VAT | 17 / 17 | ✓ all passed | 12.6 s |

## Differences

**us-outfitters-discount**

- otherCharges: expected null, got 24
- lineItems (4 lines instead of 5): line 5: expected "Shipping" 1 × 24 = 24, got nothing

**es-tapas-receipt-photo**

- documentNumber: expected "T-001-004512", got "T-001-00431"
- issueDate: expected "2026-11-27", got "2026-11-21"
