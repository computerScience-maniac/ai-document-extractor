"use client";

import type { ReactNode } from "react";

import { runChecks, type FieldPath, type Issue } from "@/lib/invoice/checks";
import {
  addLineItem,
  formatNumberInput,
  formatTaxRates,
  issuesByField,
  parseNumberInput,
  parseTaxRates,
  removeLineItem,
  updateLineItem,
} from "@/lib/invoice/edit";
import type { Invoice, LineItem } from "@/lib/invoice/schema";

import { Field, IssueNotes, ParsedInput, TextArea, TextInput, inputClass } from "./fields";

type TextFieldName =
  | "supplierName"
  | "supplierAddress"
  | "supplierTaxId"
  | "customerName"
  | "documentNumber"
  | "issueDate"
  | "dueDate"
  | "currency";

type AmountFieldName = "subtotal" | "taxAmount" | "total";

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

  const amountField = (field: AmountFieldName, label: string) => (
    <Field label={label + currency} issues={issuesFor(field)}>
      <ParsedInput
        value={invoice[field]}
        format={formatAmount}
        parse={parseNumberInput}
        onChange={(value) => set({ [field]: value })}
        inputMode="decimal"
        className="text-right"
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
        <Field label="Tax rates (%)" issues={issuesFor("taxRates")}>
          <ParsedInput
            value={invoice.taxRates}
            format={formatTaxRates}
            parse={parseTaxRates}
            onChange={(taxRates) => set({ taxRates })}
            placeholder="e.g. 5.5, 20"
            className="text-right"
          />
        </Field>
        {amountField("taxAmount", "Tax amount")}
        {amountField("total", "Total")}
      </Section>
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
                        className="text-right"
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
