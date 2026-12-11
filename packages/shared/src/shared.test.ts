import { describe, expect, it } from 'vitest';
import { parseProjectRows, hasNoInvoice, vatSplit, buildZatcaQr, formatSar, parseAmount, parseZatcaQr, toDecimalString, vatFromInclusive, sum, t } from './index';

describe('money', () => {
  it('parses common inputs to halalas', () => {
    expect(parseAmount('1,234.5')).toBe(123450);
    expect(parseAmount('١٢٣٫٤٥')).toBe(12345);
    expect(parseAmount('SAR 10')).toBe(1000);
    expect(parseAmount('0.1')).toBe(10);
    expect(parseAmount('1.234')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('')).toBeNull();
  });
  it('sums without float drift', () => {
    expect(sum(['0.10', '0.20', 0.3])).toBe(60);
    expect(toDecimalString(sum(['1150.00', '280.00']))).toBe('1430.00');
  });
  it('formats', () => {
    expect(formatSar('1234567.5')).toBe('SAR 1,234,567.50');
    expect(formatSar(-5)).toBe('-SAR 5.00');
  });
  it('extracts VAT from an inclusive total', () => {
    expect(vatFromInclusive(11500)).toBe(1500);
    expect(vatFromInclusive(30000)).toBe(3913);
  });
});

describe('ZATCA QR', () => {
  it('round-trips, including Arabic seller names', () => {
    const qr = buildZatcaQr({ sellerName: 'شركة ساسكو', vatNumber: '300000000000003', timestamp: '2026-11-20T10:15:00Z', total: '115.00', vat: '15.00' });
    expect(parseZatcaQr(qr)).toEqual({
      sellerName: 'شركة ساسكو', vatNumber: '300000000000003', timestamp: '2026-11-20T10:15:00Z', date: '2026-11-20', total: '115.00', vat: '15.00',
    });
  });
  it('decodes the ZATCA spec sample', () => {
    // Sample from the ZATCA QR code guideline (seller "Bobs Records").
    const qr = 'AQxCb2JzIFJlY29yZHMCDzMxMDEyMjM5MzUwMDAwMwMUMjAyMi0wNC0yNVQxNTozMDowMFoEBzEwMDAuMDAFBjE1MC4wMA==';
    const inv = parseZatcaQr(qr);
    expect(inv?.sellerName).toBe('Bobs Records');
    expect(inv?.vatNumber).toBe('310122393500003');
    expect(inv?.date).toBe('2022-04-25');
    expect(inv?.total).toBe('1000.00');
    expect(inv?.vat).toBe('150.00');
  });
  it('rejects non-ZATCA codes', () => {
    expect(parseZatcaQr('https://example.com')).toBeNull();
    expect(parseZatcaQr('hello world')).toBeNull();
  });
});

describe('i18n', () => {
  it('fills variables', () => {
    expect(t('invoiceRequired', { amount: 'SAR 100.00' })).toBe('A bill photo is required above SAR 100.00');
  });

  it('splits a bill into its 15% and 0% parts', () => {
    expect(vatSplit(11500, 1500)).toEqual([{ rate: 15, taxable: 10000, vat: 1500, total: 11500 }]);
    expect(vatSplit(120000, 0)).toEqual([{ rate: 0, taxable: 120000, vat: 0, total: 120000 }]);
    // 100 at 15% + 50 at 0%
    expect(vatSplit(16500, 1500)).toEqual([
      { rate: 15, taxable: 10000, vat: 1500, total: 11500 },
      { rate: 0, taxable: 5000, vat: 0, total: 5000 },
    ]);
    // line rounding of a halala or two stays in the 15% part
    expect(vatSplit(9000, 1174)).toEqual([{ rate: 15, taxable: 7826, vat: 1174, total: 9000 }]);
    expect(vatSplit(155250, 20250)).toEqual([{ rate: 15, taxable: 135000, vat: 20250, total: 155250 }]);
  });

  it('treats spend with no invoice as outside VAT', () => {
    expect(vatSplit(120000, 0, 5, false)).toEqual([{ rate: null, taxable: 0, vat: 0, total: 120000 }]);
    expect(hasNoInvoice({ vat_amount: '0.00', vendor_vat_number: null, invoice_number: null })).toBe(true);
    expect(hasNoInvoice({ vat_amount: '0.00', vendor_vat_number: '300000000000003', invoice_number: null })).toBe(false);
    expect(hasNoInvoice({ vat_amount: '0', vendor_vat_number: '', invoice_number: 'INV-9' })).toBe(false);
    expect(hasNoInvoice({ vat_amount: '15.00', vendor_vat_number: null, invoice_number: null })).toBe(false);
  });
});

describe('project list from Excel', () => {
  it('uses a header row to find code and name', () => {
    expect(parseProjectRows([['Project list'], ['Project name', 'Work order'], ['ABB  Dammam', 'WO-101'], ['', ''], ['abb dammam', 'WO-102'], ['Other', 'wo-101'], ['Riyadh fit-out', null], ['riyadh fit-out', null]])).toEqual([
      { code: 'WO-101', name: 'ABB Dammam' },
      { code: 'WO-102', name: 'abb dammam' },
      { code: null, name: 'Riyadh fit-out' },
    ]);
  });
  it('without a header, column A is the code and B the name; a lone value is a name', () => {
    expect(parseProjectRows([['P-1', 'Jubail plant'], [101, 'Yanbu'], ['Only a name']])).toEqual([
      { code: 'P-1', name: 'Jubail plant' },
      { code: '101', name: 'Yanbu' },
      { code: null, name: 'Only a name' },
    ]);
  });
});
