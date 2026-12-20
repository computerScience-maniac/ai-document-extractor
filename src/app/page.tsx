import { Extractor } from "@/components/Extractor";
import { Hero } from "@/components/Hero";
import { dailyLimit } from "@/lib/rate-limit/limits";

const STEPS = [
  {
    title: "1. Upload",
    text: "Drop PDFs or photos of invoices and receipts, several at once, in any language.",
  },
  {
    title: "2. Check",
    text: "The AI fills in supplier, dates, line items and totals. Automatic checks flag anything that doesn't add up, right next to the field.",
  },
  {
    title: "3. Export",
    text: "Fix a field and the checks run again. Download one document or all of them as Excel or CSV, or copy them as JSON.",
  },
];

const CHECKS = [
  "Supplier, date and total are present",
  "Dates are real dates, and the due date is not before the issue date",
  "Quantity × unit price = line total, for every line (no quantity shown counts as 1)",
  "The line items add up to the subtotal, or to the total when prices include tax",
  "Without a subtotal, the line items (plus the tax when it is added on top) add up to the total",
  "Subtotal + tax = total",
  "Each tax rate is between 0% and 100%; a rate like 0.2 is flagged as a likely fraction of 20%",
  "With a single tax rate, the tax amount matches the rate: total × rate ÷ (100 + rate)",
  "A 0% rate has no tax amount",
];

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-16 px-4 py-6 sm:px-6">
      <div className="flex flex-col gap-2">
        <header className="flex items-center gap-2 text-sm font-semibold text-neutral-900">
          AI Document Extractor
          <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-600">
            Demo
          </span>
        </header>

        <Extractor intro={<Hero dailyLimit={dailyLimit()} />} />
      </div>

      <section className="grid gap-10 border-t border-neutral-200 pt-12 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          <h2 className="text-xl font-semibold text-neutral-900">How it works</h2>
          <ol className="flex flex-col gap-4">
            {STEPS.map((step) => (
              <li key={step.title} className="flex flex-col gap-1">
                <span className="text-sm font-semibold text-neutral-900">{step.title}</span>
                <span className="text-sm text-neutral-600">{step.text}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="flex flex-col gap-4">
          <h2 className="text-xl font-semibold text-neutral-900">What gets checked</h2>
          <p className="text-sm text-neutral-600">
            The AI only reads the document. The checks are plain arithmetic, run in your browser
            on every edit, so a misread number or a supplier&apos;s mistake doesn&apos;t slip
            through. Differences of a few cents from rounding are accepted.
          </p>
          <ul className="flex flex-col gap-2">
            {CHECKS.map((check) => (
              <li key={check} className="flex gap-2 text-sm text-neutral-800">
                <span aria-hidden className="text-emerald-600">
                  ✓
                </span>
                {check}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <footer className="flex flex-col gap-2 border-t border-neutral-200 py-6 text-xs text-neutral-500 sm:flex-row sm:justify-between">
        <p>All companies in the sample documents are fictional.</p>
        <p>
          Built by Omar Mounsif ·{" "}
          <a href="https://omar-mounsif.vercel.app" className="underline-offset-2 hover:text-neutral-800 hover:underline">
            Portfolio
          </a>{" "}
          ·{" "}
          <a
            href="https://github.com/computerScience-maniac/ai-document-extractor"
            className="underline-offset-2 hover:text-neutral-800 hover:underline"
          >
            Code
          </a>
        </p>
      </footer>
    </main>
  );
}
