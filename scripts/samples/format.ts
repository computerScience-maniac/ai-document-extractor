/**
 * Formats amounts and dates the way each country prints them, so the samples
 * test the extractor on real-world conventions ("1 234,50 €", "11/14/2026").
 *
 * Written by hand instead of with Intl: Intl's French output uses a narrow
 * no-break space that the standard PDF fonts cannot draw.
 */
import type { Locale } from "./data";

export function formatNumber(value: number, locale: Locale, decimals = 2): string {
  const [whole, fraction] = Math.abs(value).toFixed(decimals).split(".");
  const separator = locale === "fr-FR" ? " " : ",";
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, separator);
  const sign = value < 0 ? "-" : "";
  if (!fraction) return sign + grouped;
  return sign + grouped + (locale === "fr-FR" ? "," : ".") + fraction;
}

export function formatMoney(value: number, locale: Locale): string {
  const number = formatNumber(value, locale);
  if (locale === "fr-FR") return `${number} €`;
  return locale === "en-GB" ? `£${number}` : `$${number}`;
}

/** Quantities and tax rates: "2", "20", or one decimal when needed ("3.5", "5,5"). */
export function formatShort(value: number, locale: Locale): string {
  return Number.isInteger(value) ? String(value) : formatNumber(value, locale, 1);
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Date styles as printed: "03 Nov 2026", "November 14, 2026", "28/10/2026", "11/21/2026". */
export function formatDate(iso: string, style: "short-month" | "long-us" | "numeric", locale: Locale): string {
  const [year, month, day] = iso.split("-");
  const monthName = MONTHS[Number(month) - 1];
  switch (style) {
    case "short-month":
      return `${day} ${monthName.slice(0, 3)} ${year}`;
    case "long-us":
      return `${monthName} ${Number(day)}, ${year}`;
    case "numeric":
      return locale === "en-US" ? `${month}/${day}/${year}` : `${day}/${month}/${year}`;
  }
}
