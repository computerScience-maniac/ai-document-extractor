"use client";

import { useState } from "react";

import { ACCEPTED_EXTENSIONS } from "@/lib/extraction/file";
import { samples, type Sample } from "@/lib/samples";

/** Drop or pick files, or start from one of the ready-made samples. */
export function UploadPanel({
  onFiles,
  onSample,
}: {
  onFiles: (files: File[]) => void;
  onSample: (sample: Sample) => void;
}) {
  const [dragging, setDragging] = useState(false);

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold text-neutral-900">Try a sample</h2>
        <ul className="grid gap-2">
          {samples.map((sample) => (
            <li key={sample.id}>
              <button
                type="button"
                onClick={() => onSample(sample)}
                className="flex w-full flex-col items-start rounded-lg border border-neutral-200 px-3 py-2 text-left transition hover:border-neutral-400 hover:bg-neutral-50"
              >
                <span className="text-sm font-medium text-neutral-900">{sample.title}</span>
                <span className="text-xs text-neutral-500">{sample.description}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section id="upload" className="flex scroll-mt-4 flex-col gap-2">
        <h2 className="text-sm font-semibold text-neutral-900">Or upload your own</h2>
        <label
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            onFiles(Array.from(event.dataTransfer.files));
          }}
          className={`flex flex-1 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed px-4 py-10 text-center transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-neutral-900 has-[:focus-visible]:ring-offset-2 ${
            dragging ? "border-neutral-900 bg-neutral-50" : "border-neutral-300 hover:border-neutral-500"
          }`}
        >
          <span className="text-sm font-medium text-neutral-900">
            Drop invoices or receipts here, or click to choose
          </span>
          <span className="text-xs text-neutral-500">
            PDF, JPG or PNG · up to 4 MB each · large photos are shrunk automatically
          </span>
          <input
            type="file"
            multiple
            accept={ACCEPTED_EXTENSIONS}
            className="sr-only"
            onChange={(event) => {
              onFiles(Array.from(event.target.files ?? []));
              // Lets the same file be chosen again later.
              event.target.value = "";
            }}
          />
        </label>
      </section>
    </div>
  );
}
