# Evaluation results

Run on 2026-12-14 with `npm run eval`: 18 documents, each read once by the AI, exactly as in the app.
Text is compared ignoring case, spaces and punctuation; amounts must match to the cent; a field that is not on
the document must come back empty (an invented value counts as wrong).

## Summary

| | |
|---|---|
| Documents read | 18 of 18 |
| Fields right | 267 of 270 (98.9%) |
| Line item cells right (description, quantity, unit price, total) | 572 of 572 (100.0%) |
| Documents with every field right | 16 of 18 |
| Deliberate mistakes caught by the checks | 4 of 4 documents |
| False alarms on correct documents | 0 of 14 documents |
| Median time per document | 9.2 s |

## Accuracy per field

| Field | Right | Accuracy |
|---|---|---|
| Document type (invoice / receipt) | 18 / 18 | 100.0% |
| Supplier name | 18 / 18 | 100.0% |
| Supplier address | 17 / 18 | 94.4% |
| Supplier tax ID | 18 / 18 | 100.0% |
| Customer name | 18 / 18 | 100.0% |
| Invoice / receipt number | 17 / 18 | 94.4% |
| Issue date | 17 / 18 | 94.4% |
| Due date | 18 / 18 | 100.0% |
| Currency | 18 / 18 | 100.0% |
| Prices include tax | 18 / 18 | 100.0% |
| Subtotal | 18 / 18 | 100.0% |
| Tax rates | 18 / 18 | 100.0% |
| Tax amount | 18 / 18 | 100.0% |
| Total | 18 / 18 | 100.0% |
| All line items exactly right | 18 / 18 | 100.0% |

## Per document

| Document | What it tests | Fields right | Checks | Time |
|---|---|---|---|---|
| stationery-invoice | Demo sample (modern, en-GB) | 15 / 15 | ✓ all passed | 11.1 s |
| catering-invoice | Demo sample (classic, fr-FR) | 15 / 15 | ✓ all passed | 3.1 s |
| web-studio-invoice | Demo sample (minimal, en-US) | 15 / 15 | ✓ caught: lines-sum, total-math | 14.9 s |
| bakery-receipt | Demo sample (receipt photo, fr-FR) | 15 / 15 | ✓ all passed | 11.1 s |
| hardware-receipt | Demo sample (receipt scan, en-US) | 15 / 15 | ✓ all passed | 6.7 s |
| de-print-shop-invoice | German, 1.234,56 € amounts, dd.mm.yyyy dates | 15 / 15 | ✓ all passed | 11.6 s |
| ca-snow-removal-invoice | Canada: $ must be read as CAD; GST and PST | 15 / 15 | ✓ all passed | 16.9 s |
| ch-watch-repair-invoice | Switzerland: CHF, 1'234.50 amounts, MWST 8.1% | 15 / 15 | ✓ all passed | 3.2 s |
| uk-builders-merchant-3-pages | Multi-page invoice: 64 lines over 3 pages | 15 / 15 | ✓ all passed | 19.0 s |
| us-tutoring-line-error | Deliberate error: 4 × $60.00 printed as $260.00; no due date, no tax ID | 15 / 15 | ✓ caught: line-math | 5.1 s |
| nl-gardener-total-error | Deliberate error: total printed as 675,03 instead of 657,03 (Dutch) | 15 / 15 | ✓ caught: total-math | 9.2 s |
| ie-print-due-before-issue | Deliberate error: due date before the issue date (Ireland, VAT 23%) | 15 / 15 | ✓ caught: due-before-issue | 3.0 s |
| uk-furniture-credit-note | Credit note: negative amounts, no due date | 15 / 15 | ✓ all passed | 5.2 s |
| us-outfitters-discount | Discount as a negative line, shipping line, sales tax 8.845% | 15 / 15 | ✓ all passed | 2.9 s |
| in-electricals-gst-invoice | India: ₹ amounts in lakhs (1,09,362.40), CGST + SGST | 15 / 15 | ✓ all passed | 10.3 s |
| us-coffee-blurry-photo | Blurry phone photo of a receipt | 15 / 15 | ✓ all passed | 10.8 s |
| uk-pub-faded-scan | Faded thermal receipt scan; prices include VAT | 14 / 15 | ✓ all passed | 6.3 s |
| es-tapas-receipt-photo | Spanish receipt photo, IVA included, tilted | 13 / 15 | ✓ all passed | 8.9 s |

## Differences

**uk-pub-faded-scan**

- supplierAddress: expected "9 Market Place, York YO1 8RS", got "9 Market Place York Y01 8RS"

**es-tapas-receipt-photo**

- documentNumber: expected "T-001-004512", got "T-001-004311"
- issueDate: expected "2026-11-27", got "2026-11-21"
