"use client";

import {
  useEffect,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from "react";

import type { Issue } from "@/lib/invoice/checks";

/** Small form building blocks shared by the review screen. */

const INPUT_BASE =
  "w-full rounded-md border px-2.5 py-1.5 text-sm text-neutral-900 outline-none transition focus:ring-2";

/** `warn` marks a value that failed a check; `invalid` one that cannot be read. */
export function inputClass(state: { warn?: boolean; invalid?: boolean } = {}, extra = ""): string {
  const look = state.invalid
    ? "border-red-500 bg-red-50 focus:ring-red-200"
    : state.warn
      ? "border-orange-400 bg-orange-50 focus:ring-orange-200"
      : "border-neutral-300 bg-white focus:border-neutral-500 focus:ring-neutral-200";
  return `${INPUT_BASE} ${look} ${extra}`;
}

/** A labelled field with its check warnings underneath. */
export function Field({
  label,
  issues = [],
  className = "",
  children,
}: {
  label: string;
  issues?: Issue[];
  className?: string;
  children: ReactNode;
}) {
  return (
    <label className={`flex flex-col gap-1 ${className}`}>
      <span className="text-xs font-medium uppercase tracking-wide text-neutral-500">{label}</span>
      {children}
      <IssueNotes issues={issues} />
    </label>
  );
}

/** The one-line explanations of failed checks: orange warnings, red errors. */
export function IssueNotes({ issues }: { issues: Issue[] }) {
  if (issues.length === 0) return null;
  return (
    <ul className="flex flex-col gap-0.5">
      {issues.map((issue) => (
        <li
          key={issue.check + issue.message}
          className={`flex gap-1.5 text-xs ${issue.severity === "error" ? "text-red-700" : "text-orange-700"}`}
        >
          <span aria-hidden>{issue.severity === "error" ? "✕" : "⚠"}</span>
          <span>{issue.message}</span>
        </li>
      ))}
    </ul>
  );
}

/** True when one of the issues is an error, shown in red instead of orange. */
export function hasError(issues: Issue[]): boolean {
  return issues.some((issue) => issue.severity === "error");
}

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">;

export function TextInput({
  value,
  onChange,
  warn,
  className,
  ...rest
}: InputProps & { value: string; onChange: (value: string) => void; warn?: boolean }) {
  return (
    <input
      dir="auto" // right-to-left text (Arabic, Hebrew) reads correctly
      {...rest}
      type="text"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={inputClass({ warn }, className)}
    />
  );
}

/**
 * A text box that grows with its content, so a long description or address
 * is always shown in full instead of being cut off.
 */
export function TextArea({
  value,
  onChange,
  warn,
  className = "",
  ...rest
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange"> & {
  value: string;
  onChange: (value: string) => void;
  warn?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  // Fit the height to the text, now and whenever the box changes width.
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const fit = () => {
      box.style.height = "auto";
      box.style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => observer.disconnect();
  }, [value]);

  return (
    <textarea
      dir="auto"
      rows={1}
      {...rest}
      ref={ref}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={inputClass({ warn }, `resize-none overflow-hidden ${className}`)}
    />
  );
}

/**
 * Numbers line up on the right on wider screens, where they form columns. On
 * a phone each field stands alone, so they read from the left like the rest.
 */
export const NUMBER_ALIGN = "text-left sm:text-right";

/**
 * An input for a value that has to be read from text, like a number.
 *
 * It keeps the reviewer's own text while they type ("12." or "1.234,5"),
 * saves the value as soon as it can be read, and tidies the text when they
 * leave the box. Text that cannot be read is outlined in red and not saved.
 */
export function ParsedInput<T>({
  value,
  format,
  parse,
  onChange,
  warn,
  error,
  className,
  ...rest
}: InputProps & {
  value: T;
  format: (value: T) => string;
  /** Returns undefined when the text cannot be read. */
  parse: (text: string) => T | undefined;
  onChange: (value: T) => void;
  warn?: boolean;
  /** The value can be read but cannot be right (e.g. a negative tax rate): red. */
  error?: boolean;
}) {
  const formatted = format(value);
  const [draft, setDraft] = useState(formatted);
  const [synced, setSynced] = useState(formatted);

  // The value changed from outside (e.g. "Undo my changes"): show it.
  if (formatted !== synced) {
    setSynced(formatted);
    setDraft(formatted);
  }

  const invalid = parse(draft) === undefined;

  /** True between a finger tapping into the box and the click that follows. */
  const focusedByTouch = useRef(false);

  return (
    <input
      {...rest}
      type="text"
      value={draft}
      aria-invalid={invalid || error}
      title={invalid ? "This is not a number." : rest.title}
      onPointerDown={(event) => {
        focusedByTouch.current =
          event.pointerType === "touch" && document.activeElement !== event.currentTarget;
      }}
      // A tap into a number puts the cursor at its end, ready to correct it,
      // instead of wherever the finger landed. The click comes after the
      // phone has placed the cursor, so this wins. Later taps place it freely.
      onClick={(event) => {
        if (!focusedByTouch.current) return;
        focusedByTouch.current = false;
        const end = event.currentTarget.value.length;
        event.currentTarget.setSelectionRange(end, end);
      }}
      onChange={(event) => {
        const text = event.target.value;
        setDraft(text);
        const parsed = parse(text);
        if (parsed !== undefined) {
          setSynced(format(parsed));
          onChange(parsed);
        }
      }}
      onBlur={() => {
        if (!invalid) setDraft(formatted);
      }}
      className={inputClass({ warn, invalid: invalid || error }, className)}
    />
  );
}
