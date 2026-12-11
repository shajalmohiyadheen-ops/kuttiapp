"use client";

import { formatSar, vatSplit } from "@expresscash/shared";

/** "15%: 100.00 + VAT 15.00 · 0%: 50.00" for a bill, worked out from its total and VAT (halalas). */
export function VatSplitLine({ total, vat, noInvoice = false }: { total: number | null; vat: number | null; noInvoice?: boolean }) {
  if (!total || total <= 0) return null;
  const parts = vatSplit(total, vat ?? 0, 5, !noInvoice);
  if (parts[0].rate === null) return <div className="small muted">No invoice: no VAT</div>;
  return (
    <div className="small muted">
      {parts.map((p, i) => (
        <span key={String(p.rate)}>
          {i > 0 && " · "}
          <strong>VAT {p.rate}%</strong>: {formatSar(p.taxable, { halalas: true })}
          {p.vat > 0 && <> + VAT {formatSar(p.vat, { halalas: true })}</>}
        </span>
      ))}
    </div>
  );
}
