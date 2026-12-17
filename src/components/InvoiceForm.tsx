"use client";

import { useId, useState, type ReactNode } from "react";

import { runChecks, type FieldPath, type Issue } from "@/lib/invoice/checks";
import {
  addLineItem,
  formatNumberInput,
  issuesByField,
  parseNumberInput,
  parseRateInput,
  rateIndexes,
  ratesFromBoxes,
  removeLineItem,
  sameValues,
  updateLineItem,
} from "@/lib/invoice/edit";
import type { Invoice, LineItem } from "@/lib/invoice/schema";

import {
  Field,
  IssueNotes,
  NUMBER_ALIGN,
  ParsedInput,
  TextArea,
  TextInput,
  hasError,
  inputClass,
} from "./fields";

type TextFieldName =
  | "supplierName"
  | "supplierAddress"
  | "supplierTaxId"
  | "customerName"
  | "documentNumber"
  | "issueDate"
  | "dueDate"
  | "currency";

type AmountFieldName = "subtotal" | "zeroRateBase" | "taxAmount" | "otherCharges" | "total";

const formatAmount = (value: number | null) => formatNumberInput(value, 2);
const formatQuantity = (value: number | null) => formatNumberInput(value);

/**
 * Every extracted field, editable. The checks run again on each change,
 * so a warning disappears as soon as the value is corrected.
 */
export function InvoiceForm({
  invoice,
  onChange,
}: {
  invoice: Invoice;
  onChange: (invoice: Invoice) => void;
}) {
  const issues = issuesByField(runChecks(invoice));
  const issuesFor = (field: FieldPath): Issue[] => issues.get(field) ?? [];
  const set = (change: Partial<Invoice>) => onChange({ ...invoice, ...change });
  const currency = invoice.currency.trim() ? ` (${invoice.currency.trim()})` : "";

  const textField = (
    field: TextFieldName,
    label: string,
    options: { placeholder?: string; className?: string; multiline?: boolean } = {},
  ) => {
    const Input = options.multiline ? TextArea : TextInput;
    return (
      <Field label={label} issues={issuesFor(field)} className={options.className}>
        <Input
          value={invoice[field]}
          onChange={(value) => set({ [field]: value })}
          placeholder={options.placeholder}
          warn={issuesFor(field).length > 0}
        />
      </Field>
    );
  };

  const amountField = (field: AmountFieldName, label: string, placeholder?: string) => (
    <Field
      label={label + currency}
      issues={issuesFor(field)}
      onFix={(fix) => set({ [fix.field]: fix.value })}
    >
      <ParsedInput
        value={invoice[field]}
        format={formatAmount}
        parse={parseNumberInput}
        onChange={(value) => set({ [field]: value })}
        inputMode="decimal"
        placeholder={placeholder}
        className={NUMBER_ALIGN}
        warn={issuesFor(field).length > 0}
      />
    </Field>
  );

  return (
    <div className="flex flex-col gap-6">
      <Section title="Document">
        <Field label="Type">
          <select
            value={invoice.documentType}
            onChange={(event) =>
              set({ documentType: event.target.value as Invoice["documentType"] })
            }
            className={inputClass()}
          >
            <option value="invoice">Invoice</option>
            <option value="receipt">Receipt</option>
          </select>
        </Field>
        {textField("documentNumber", "Number")}
        {textField("issueDate", "Issue date", { placeholder: "YYYY-MM-DD" })}
        {textField("dueDate", "Due date", { placeholder: "YYYY-MM-DD" })}
        {textField("currency", "Currency", { placeholder: "e.g. EUR" })}
      </Section>

      <Section title="Supplier">
        {textField("supplierName", "Name")}
        {textField("supplierTaxId", "Tax ID")}
        {textField("supplierAddress", "Address", { className: "sm:col-span-2", multiline: true })}
      </Section>

      <Section title="Customer">{textField("customerName", "Name", { className: "sm:col-span-2" })}</Section>

      <LineItemsTable
        invoice={invoice}
        issuesFor={issuesFor}
        onChange={onChange}
      />

      <Section title="Totals">
        <label className="flex items-center gap-2 text-sm text-neutral-700 sm:col-span-2">
          <input
            type="checkbox"
            checked={invoice.pricesIncludeTax}
            onChange={(event) => set({ pricesIncludeTax: event.target.checked })}
            className="size-4 accent-neutral-900"
          />
          Line prices already include tax
        </label>
        {amountField("subtotal", "Subtotal")}
        <TaxRatesField
          rates={invoice.taxRates}
          issuesFor={issuesFor}
          onChange={(taxRates) => set({ taxRates })}
        />
        {/* Only asked when a 0% rate is listed: its base decides whether it counts as a rate. */}
        {(invoice.taxRates.includes(0) || invoice.zeroRateBase !== null) &&
          amountField("zeroRateBase", "Taxed at 0% (base)")}
        {amountField("taxAmount", "Tax amount")}
        {amountField("otherCharges", "Other charges", "Stamp duty, delivery, tip…")}
        {amountField("total", "Total")}
      </Section>
    </div>
  );
}

/**
 * One small box per tax rate, so "5,5" is always 5.5 and two rates are never
 * read as one. A box can stay empty while it is being filled in: only the
 * rates typed in are saved.
 */
function TaxRatesField({
  rates,
  issuesFor,
  onChange,
}: {
  rates: number[];
  issuesFor: (field: FieldPath) => Issue[];
  onChange: (rates: number[]) => void;
}) {
  const labelId = useId();

  // The boxes as shown, with stable ids so removing one never moves a
  // half-typed value into another box. `nextId` numbers the boxes to come.
  const [state, setState] = useState(() => ({
    boxes: rates.map((rate, i) => ({ id: i, rate: rate as number | null })),
    nextId: rates.length,
  }));
  const [synced, setSynced] = useState(rates);

  // The rates changed from outside (e.g. "Restore the AI's reading"): show them.
  if (!sameValues(rates, synced)) {
    setSynced(rates);
    setState({
      boxes: rates.map((rate, i) => ({ id: state.nextId + i, rate })),
      nextId: state.nextId + rates.length,
    });
  }

  // Always at least one box to type in.
  const shown = state.boxes.length > 0 ? state.boxes : [{ id: -1, rate: null }];
  const indexes = rateIndexes(shown.map((box) => box.rate));

  function update(boxes: { id: number; rate: number | null }[], nextId = state.nextId) {
    setState({ boxes, nextId });
    const saved = ratesFromBoxes(boxes.map((box) => box.rate));
    setSynced(saved);
    onChange(saved);
  }

  const notes: Issue[] = [];

  return (
    <div role="group" aria-labelledby={labelId} className="flex flex-col gap-1">
      <span id={labelId} className="text-xs font-medium uppercase tracking-wide text-neutral-500">
        Tax rates (%)
      </span>
      <div className="flex flex-wrap items-center gap-2">
        {shown.map((box, i) => {
          const index = indexes[i];
          const boxIssues = index === null ? [] : issuesFor(`taxRates.${index}`);
          // With several boxes, each note says which rate it is about.
          notes.push(
            ...boxIssues.map((issue) =>
              shown.length > 1 ? { ...issue, message: `Rate ${i + 1}: ${issue.message}` } : issue,
            ),
          );
          return (
            <div key={box.id} className="flex items-center gap-0.5">
              <ParsedInput
                value={box.rate}
                format={formatQuantity}
                parse={parseRateInput}
                onChange={(rate) =>
                  update(shown.map((other) => (other.id === box.id ? { ...other, rate } : other)))
                }
                inputMode="decimal"
                placeholder="e.g. 20"
                aria-label={shown.length > 1 ? `Tax rate ${i + 1} (%)` : "Tax rate (%)"}
                className={`w-20 ${NUMBER_ALIGN}`}
                warn={boxIssues.length > 0}
                error={hasError(boxIssues)}
              />
              {shown.length > 1 && (
                <button
                  type="button"
                  onClick={() => update(shown.filter((other) => other.id !== box.id))}
                  className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
                  aria-label={`Remove tax rate ${i + 1}`}
                  title="Remove this rate"
                >
                  ✕
                </button>
              )}
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => update([...shown, { id: state.nextId, rate: null }], state.nextId + 1)}
          className="rounded-md px-2 py-1 text-sm font-medium text-neutral-700 hover:bg-neutral-100"
        >
          + Add rate
        </button>
      </div>
      <IssueNotes issues={notes} />
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="grid gap-3 sm:grid-cols-2">
      <legend className="mb-2 text-sm font-semibold text-neutral-900">{title}</legend>
      {children}
    </fieldset>
  );
}

const NUMBER_COLUMNS = [
  { key: "quantity", label: "Qty" },
  { key: "unitPrice", label: "Unit price" },
  { key: "lineTotal", label: "Line total" },
] as const;

/**
 * One row per line on wide screens; on a phone each line becomes a small
 * card (description on top, the three numbers below) instead of a table
 * that would need sideways scrolling.
 */
const LINE_GRID =
  "grid grid-cols-3 gap-1.5 sm:grid-cols-[minmax(0,1fr)_4.5rem_6.5rem_6.5rem_2rem] sm:items-start";

function LineItemsTable({
  invoice,
  issuesFor,
  onChange,
}: {
  invoice: Invoice;
  issuesFor: (field: FieldPath) => Issue[];
  onChange: (invoice: Invoice) => void;
}) {
  const lines = invoice.lineItems;

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-semibold text-neutral-900">
        Line items <span className="font-normal text-neutral-500">({lines.length})</span>
      </legend>

      {lines.length === 0 ? (
        <p className="rounded-md border border-dashed border-neutral-300 px-3 py-4 text-center text-sm text-neutral-500">
          No line items. Add one if the document lists products or services.
        </p>
      ) : (
        <div className="flex flex-col gap-2 sm:gap-1">
          <div
            className={`${LINE_GRID} hidden text-xs font-medium uppercase tracking-wide text-neutral-500 sm:grid`}
            aria-hidden
          >
            <span>Description</span>
            {NUMBER_COLUMNS.map((column) => (
              <span key={column.key} className="text-right">
                {column.label}
              </span>
            ))}
          </div>

          {lines.map((line, index) => {
            const cellIssues = (key: keyof LineItem) => issuesFor(`lineItems.${index}.${key}`);
            const rowIssues = (["description", "quantity", "unitPrice", "lineTotal"] as const).flatMap(
              cellIssues,
            );
            const change = (patch: Partial<LineItem>) =>
              onChange(updateLineItem(invoice, index, patch));
            const name = `Line ${index + 1}`;

            return (
              <div
                key={index}
                className="flex flex-col gap-1 rounded-md border border-neutral-200 p-2 sm:border-0 sm:p-0"
              >
                <div className={LINE_GRID}>
                  <div className="col-span-3 flex items-start gap-1.5 sm:col-span-1">
                    <TextArea
                      value={line.description}
                      onChange={(description) => change({ description })}
                      aria-label={`${name} description`}
                      placeholder="Description"
                    />
                    <RemoveLineButton
                      name={name}
                      onClick={() => onChange(removeLineItem(invoice, index))}
                      className="sm:hidden"
                    />
                  </div>
                  {NUMBER_COLUMNS.map(({ key, label }) => (
                    <label key={key} className="flex flex-col gap-0.5">
                      <span className="text-[11px] uppercase tracking-wide text-neutral-500 sm:hidden">
                        {label}
                      </span>
                      <ParsedInput
                        value={line[key]}
                        format={key === "quantity" ? formatQuantity : formatAmount}
                        parse={parseNumberInput}
                        onChange={(value) => change({ [key]: value })}
                        inputMode="decimal"
                        className={NUMBER_ALIGN}
                        aria-label={`${name} ${label.toLowerCase()}`}
                        warn={cellIssues(key).length > 0}
                      />
                    </label>
                  ))}
                  <RemoveLineButton
                    name={name}
                    onClick={() => onChange(removeLineItem(invoice, index))}
                    className="hidden sm:block"
                  />
                </div>
                <IssueNotes issues={rowIssues} />
              </div>
            );
          })}
        </div>
      )}

      <button
        type="button"
        onClick={() => onChange(addLineItem(invoice))}
        className="self-start rounded-md px-2 py-1 text-sm font-medium text-neutral-700 hover:bg-neutral-100"
      >
        + Add a line
      </button>
    </fieldset>
  );
}

function RemoveLineButton({
  name,
  onClick,
  className,
}: {
  name: string;
  onClick: () => void;
  className: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 ${className}`}
      aria-label={`Remove ${name.toLowerCase()}`}
      title="Remove this line"
    >
      ✕
    </button>
  );
}
