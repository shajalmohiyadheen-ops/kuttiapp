// All money in Express Cash is SAR with 2 decimals. We do arithmetic in halalas
// (integer cents) so 0.1 + 0.2 style float errors never reach a total.

export const CURRENCY = 'SAR';

/** Parse user input like "1,234.5" or "١٢٣٫٤٥" (Arabic-Indic digits) into halalas. Returns null if invalid. */
export function parseAmount(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    return Math.round(input * 100);
  }
  const normalized = toLatinDigits(input)
    .replace(/[\s,،]/g, '')
    .replace('٫', '.')
    .replace(/^SAR/i, '')
    .replace(/ر\.?س\.?$/, '');
  if (!/^-?\d+(\.\d{0,2})?$/.test(normalized)) return null;
  const [whole, frac = ''] = normalized.replace('-', '').split('.');
  const halalas = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  return normalized.startsWith('-') ? -halalas : halalas;
}

export function toLatinDigits(s: string): string {
  return s
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/** halalas -> "1234.50" (what the database expects) */
export function toDecimalString(halalas: number): string {
  const sign = halalas < 0 ? '-' : '';
  const abs = Math.abs(Math.round(halalas));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Database numeric (string or number) -> halalas */
export function fromDb(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  return parseAmount(String(value)) ?? 0;
}

/** Format for display: "SAR 1,234.50" / "1,234.50 ر.س" */
export function formatSar(value: number | string | null | undefined, opts: { halalas?: boolean } = {}): string {
  const halalas = opts.halalas ? Number(value ?? 0) : fromDb(value as string | number | null | undefined);
  const sign = halalas < 0 ? '-' : '';
  const abs = Math.abs(halalas);
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const body = `${whole}.${String(abs % 100).padStart(2, '0')}`;
  return `${sign}SAR ${body}`;
}

/** VAT contained in a VAT-inclusive total, in halalas. Default KSA rate 15%. */
export function vatFromInclusive(totalHalalas: number, rate = 0.15): number {
  return Math.round((totalHalalas * rate) / (1 + rate));
}

export function sum(values: Array<number | string | null | undefined>): number {
  return values.reduce<number>((acc, v) => acc + fromDb(v), 0);
}

export interface VatPart {
  /** VAT rate in percent: 15 or 0 (zero-rated / exempt), or null for spend with no invoice (no VAT at all). */
  rate: 15 | 0 | null;
  taxable: number; // halalas, excluding VAT
  vat: number;     // halalas
  total: number;   // halalas, taxable + vat
}

/**
 * Split a VAT-inclusive bill into its 15% part and its 0% part, using only the total and the VAT.
 * KSA has one standard rate (15%), so a bill whose VAT is less than 15% of (total - VAT) must also
 * carry zero-rated or exempt items: the 15% part is VAT / 0.15, the rest is 0%.
 * Differences of a few halalas from line-by-line rounding on the bill stay in the 15% part.
 * Returns one part for a single-rate bill, two for a mixed one. Totals always add back to the bill.
 */
export function vatSplit(totalHalalas: number, vatHalalas: number, tolerance = 5, hasInvoice = true): VatPart[] {
  const total = Math.round(totalHalalas), vat = Math.max(0, Math.round(vatHalalas));
  if (vat <= 0) return [hasInvoice ? { rate: 0, taxable: total, vat: 0, total } : { rate: null, taxable: 0, vat: 0, total }];
  const taxable15 = Math.round(vat / 0.15);
  const zero = total - taxable15 - vat;
  if (zero <= tolerance) return [{ rate: 15, taxable: total - vat, vat, total }];
  return [
    { rate: 15, taxable: taxable15, vat, total: taxable15 + vat },
    { rate: 0, taxable: zero, vat: 0, total: zero },
  ];
}

/**
 * True when an expense has no tax invoice behind it: no VAT, no vendor VAT number and no invoice number
 * (e.g. cash paid to labourers). Such spend is shown as "No invoice" with only its total, never as 0% VAT.
 */
export function hasNoInvoice(e: { vat_amount?: unknown; vendor_vat_number?: unknown; invoice_number?: unknown }): boolean {
  return fromDb(e.vat_amount as string) <= 0 && !String(e.vendor_vat_number ?? '').trim() && !String(e.invoice_number ?? '').trim();
}
