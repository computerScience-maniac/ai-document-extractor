/**
 * How amounts and dates are printed on a test document: each country writes
 * them differently, and reading them right is part of what is tested.
 */

export interface PrintStyle {
  /** Decimal separator: "." or ",". */
  decimal: string;
  /** Thousands separator: ",", ".", " ", "'" or "". */
  group: string;
  /** Indian grouping: 1,23,45,678.00 (lakhs and crores). */
  indianGrouping?: boolean;
  /** Currency symbol or code as printed, e.g. "€", "CHF", "$". */
  symbol: string;
  /** "12,50 €" instead of "€12.50". */
  symbolAfter?: boolean;
  /** A space between the symbol and the number: "CHF 12.50". */
  symbolSpace?: boolean;
  /** How dates are printed, from an ISO date. */
  date: (iso: string) => string;
}

export function formatNumber(value: number, style: PrintStyle, decimals = 2): string {
  const [whole, fraction] = Math.abs(value).toFixed(decimals).split(".");
  const grouped = style.indianGrouping
    ? whole.replace(/(\d)(?=(\d\d)+\d$)/g, `$1${style.group}`)
    : whole.replace(/\B(?=(\d{3})+(?!\d))/g, style.group);
  const sign = value < 0 ? "-" : "";
  return sign + grouped + (fraction ? style.decimal + fraction : "");
}

export function formatMoney(value: number, style: PrintStyle): string {
  const number = formatNumber(value, style);
  const space = style.symbolSpace || style.symbolAfter ? " " : "";
  if (style.symbolAfter) return `${number}${space}${style.symbol}`;
  // "-€12.50", not "€-12.50".
  return number.startsWith("-")
    ? `-${style.symbol}${space}${number.slice(1)}`
    : `${style.symbol}${space}${number}`;
}

/** Quantities and rates without trailing zeros: "2", "3.5", "0,75", "8.875". */
export function formatShort(value: number, style: PrintStyle): string {
  return Number.isInteger(value) ? String(value) : formatNumber(value, style, 3).replace(/0+$/, "");
}

const pad = (n: number) => String(n).padStart(2, "0");
const parts = (iso: string) => iso.split("-").map(Number) as [number, number, number];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const dates = {
  /** 24.11.2026 (Germany, Switzerland) */
  dotted: (iso: string) => {
    const [y, m, d] = parts(iso);
    return `${pad(d)}.${pad(m)}.${y}`;
  },
  /** 24/11/2026 (UK, Ireland, Spain, India) */
  dayFirst: (iso: string) => {
    const [y, m, d] = parts(iso);
    return `${pad(d)}/${pad(m)}/${y}`;
  },
  /** 11/24/2026 (US) */
  monthFirst: (iso: string) => {
    const [y, m, d] = parts(iso);
    return `${pad(m)}/${pad(d)}/${y}`;
  },
  /** 24-11-2026 (Netherlands) */
  dashed: (iso: string) => {
    const [y, m, d] = parts(iso);
    return `${pad(d)}-${pad(m)}-${y}`;
  },
  /** Nov 24, 2026 (Canada, US) */
  monthName: (iso: string) => {
    const [y, m, d] = parts(iso);
    return `${MONTHS[m - 1]} ${d}, ${y}`;
  },
  /** 24 Nov 2026 (UK, Ireland) */
  dayMonthName: (iso: string) => {
    const [y, m, d] = parts(iso);
    return `${d} ${MONTHS[m - 1]} ${y}`;
  },
};
