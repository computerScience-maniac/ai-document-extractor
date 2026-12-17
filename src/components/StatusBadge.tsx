import type { ReactNode } from "react";

import { runChecks, summarize } from "@/lib/invoice/checks";
import { retryLabel } from "@/lib/documents/labels";
import type { DocumentEntry } from "@/lib/documents/state";

/** One short status: waiting, reading, failed, or the result of the checks. */
export function StatusBadge({ doc }: { doc: DocumentEntry }) {
  if (doc.status === "waiting") {
    if (doc.retry) {
      return (
        <Badge tone="neutral">
          <span title="The AI is busy: trying again automatically">
            {retryLabel(doc.retry)}
          </span>
        </Badge>
      );
    }
    return <Badge tone="neutral">Waiting…</Badge>;
  }
  if (doc.status === "processing") {
    return (
      <Badge tone="neutral">
        <span className="size-2 animate-pulse rounded-full bg-neutral-500" aria-hidden />
        Reading…
      </Badge>
    );
  }
  if (doc.status === "failed" || !doc.invoice) return <Badge tone="error">Failed</Badge>;

  const { ok, label } = summarize(runChecks(doc.invoice));
  return <Badge tone={ok ? "ok" : "warn"}>{ok ? `✓ ${label}` : `⚠ ${label}`}</Badge>;
}

const tones = {
  neutral: "bg-neutral-100 text-neutral-600",
  ok: "bg-emerald-50 text-emerald-700",
  warn: "bg-orange-50 text-orange-700",
  error: "bg-red-50 text-red-700",
};

function Badge({ tone, children }: { tone: keyof typeof tones; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${tones[tone]}`}
    >
      {children}
    </span>
  );
}
