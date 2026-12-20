"use client";

import { useTryFeaturedSample } from "./Extractor";

/** The top of the landing page: what the tool does, and a button that starts it. */
export function Hero({ dailyLimit }: { dailyLimit: number }) {
  const onTrySample = useTryFeaturedSample();
  return (
    <section className="flex flex-col gap-6 py-6 sm:py-10">
      <div className="flex max-w-3xl flex-col gap-4">
        <h1 className="text-4xl font-semibold tracking-tight text-neutral-900 sm:text-5xl">
          Stop typing invoices into spreadsheets.
        </h1>
        <p className="text-lg text-neutral-600">
          Upload invoices and receipts, as PDFs or photos. The AI reads the fields, automatic
          checks catch the numbers that don&apos;t add up, you review them side by side with the
          document, and export everything to Excel.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onTrySample}
          className="rounded-lg bg-neutral-900 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-neutral-700"
        >
          Try a sample invoice
        </button>
        <a
          href="#upload"
          className="rounded-lg border border-neutral-300 px-5 py-3 text-sm font-semibold text-neutral-900 transition hover:border-neutral-500"
        >
          Upload your own
        </a>
        <span className="text-sm text-neutral-500">No sign-up. Results in a few seconds.</span>
      </div>

      <aside className="max-w-3xl rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <p>
          <strong>This is a demo.</strong> Files are sent to Google&apos;s Gemini API to be read. On
          the free tier Google may use them to improve its models, so don&apos;t upload real or
          confidential documents. Nothing is saved on this demo&apos;s server: your documents and
          corrections stay only in this browser, on this device, until you press &ldquo;Clear
          all&rdquo;. Each visitor can read up to {dailyLimit} documents a day.
        </p>
      </aside>
    </section>
  );
}
