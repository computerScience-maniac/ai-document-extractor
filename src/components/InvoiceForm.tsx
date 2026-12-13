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

import { Field, IssueNotes, ParsedInput, TextInput, inputClass } from "./fields";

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
    options: { placeholder?: string; className?: string } = {},
  ) => (
    <Field label={label} issues={issuesFor(field)} className={options.className}>
      <TextInput
        value={invoice[field]}
        onChange={(value) => set({ [field]: value })}
        placeholder={options.placeholder}
        warn={issuesFor(field).length > 0}
      />
    </Field>
  );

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
        {textField("supplierAddress", "Address", { className: "sm:col-span-2" })}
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

function LineItemsTable({
  invoice,
  issuesFor,
  onChange,
}: {
  invoice: Invoice;
  issuesFor: (field: FieldPath) => Issue[];
  onChange: (invoice: Invoice) => void;
}) {
  const columns: { key: keyof LineItem; label: string; className: string }[] = [
    { key: "description", label: "Description", className: "min-w-48" },
    { key: "quantity", label: "Qty", className: "w-20" },
    { key: "unitPrice", label: "Unit price", className: "w-28" },
    { key: "lineTotal", label: "Line total", className: "w-28" },
  ];

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-semibold text-neutral-900">
        Line items <span className="font-normal text-neutral-500">({invoice.lineItems.length})</span>
      </legend>

      <div className="overflow-x-auto">
        <table className="w-full border-separate border-spacing-x-1.5 border-spacing-y-1 text-sm">
          <thead>
            <tr className="text-left text-xs font-medium uppercase tracking-wide text-neutral-500">
              {columns.map((column) => (
                <th key={column.key} className={`font-medium ${column.className}`}>
                  {column.label}
                </th>
              ))}
              <th className="w-8">
                <span className="sr-only">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {invoice.lineItems.map((line, index) => {
              const cellIssues = (key: keyof LineItem) => issuesFor(`lineItems.${index}.${key}`);
              const rowIssues = columns.flatMap((column) => cellIssues(column.key));
              const change = (patch: Partial<LineItem>) =>
                onChange(updateLineItem(invoice, index, patch));

              return [
                <tr key={`line-${index}`}>
                  <td>
                    <TextInput
                      value={line.description}
                      onChange={(description) => change({ description })}
                      aria-label={`Line ${index + 1} description`}
                    />
                  </td>
                  {(["quantity", "unitPrice", "lineTotal"] as const).map((key) => (
                    <td key={key}>
                      <ParsedInput
                        value={line[key]}
                        format={key === "quantity" ? formatQuantity : formatAmount}
                        parse={parseNumberInput}
                        onChange={(value) => change({ [key]: value })}
                        inputMode="decimal"
                        className="text-right"
                        aria-label={`Line ${index + 1} ${key === "quantity" ? "quantity" : key === "unitPrice" ? "unit price" : "line total"}`}
                        warn={cellIssues(key).length > 0}
                      />
                    </td>
                  ))}
                  <td className="text-center">
                    <button
                      type="button"
                      onClick={() => onChange(removeLineItem(invoice, index))}
                      className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
                      aria-label={`Remove line ${index + 1}`}
                      title="Remove this line"
                    >
                      ✕
                    </button>
                  </td>
                </tr>,
                rowIssues.length > 0 && (
                  <tr key={`issues-${index}`}>
                    <td colSpan={5} className="pb-1">
                      <IssueNotes issues={rowIssues} />
                    </td>
                  </tr>
                ),
              ];
            })}
          </tbody>
        </table>
      </div>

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
