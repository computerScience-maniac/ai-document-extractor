import { Extractor } from "@/components/Extractor";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-8 px-4 py-10 sm:px-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">AI Document Extractor</h1>
        <p className="text-neutral-600">
          Stop typing invoices into spreadsheets: upload them, check the numbers in seconds,
          export to Excel.
        </p>
        <p className="text-xs text-neutral-500">
          This is a demo: please don&apos;t upload real personal or confidential documents. Files
          are processed in memory and never stored.
        </p>
      </header>

      <Extractor />
    </main>
  );
}
