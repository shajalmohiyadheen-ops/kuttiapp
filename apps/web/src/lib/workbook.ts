// Excel building shared by the browser downloads and the weekly email job.

import { fromDb, hasNoInvoice, vatSplit, type VatPart } from "@expresscash/shared";

/** A bill's 15% and 0% parts (one part for a single-rate bill). */
export function vatParts(e: Record<string, unknown>): VatPart[] {
  return vatSplit(fromDb(e.amount as string), fromDb(e.vat_amount as string), 5, !hasNoInvoice(e));
}

export interface Sheet {
  name: string;
  columns: Array<{ header: string; key: string; width?: number; money?: boolean }>;
  rows: Array<Record<string, unknown>>;
}

/** Money columns are real numbers with 2 decimals so totals work in Excel. */
export async function buildWorkbook(sheets: Sheet[]): Promise<ArrayBuffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Black Panther by STACK";
  wb.created = new Date();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name.slice(0, 31));
    ws.columns = s.columns.map((c) => ({ header: c.header, key: c.key, width: c.width ?? (c.money ? 14 : 18) }));
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    for (const r of s.rows) {
      const row: Record<string, unknown> = {};
      for (const c of s.columns) {
        const v = r[c.key];
        row[c.key] = c.money ? (v === null || v === undefined || v === "" ? null : Number(v)) : v;
      }
      ws.addRow(row);
    }
    s.columns.forEach((c, i) => {
      if (c.money) ws.getColumn(i + 1).numFmt = "#,##0.00";
    });
  }
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

interface Named {
  id: string;
  name?: string;
  code?: string | null;
  full_name?: string;
  email?: string | null;
}

/** The standard sheets for a set of expenses and transfers: Summary, Wallets, Expenses, Transfers in. */
export function standardSheets(input: {
  title: string;
  expenses: Array<Record<string, unknown>>;
  topups: Array<Record<string, unknown>>;
  balances: Array<Record<string, unknown>>;
  /** Cash withdrawn from cards and given back. */
  cashMoves?: Array<Record<string, unknown>>;
  profiles: Named[];
  projects: Named[];
  categories: Named[];
  wallets: Named[];
  invoiceName?: (e: Record<string, unknown>) => string;
}): Sheet[] {
  const nm = (list: Named[]) => new Map(list.map((x) => [x.id, x.full_name || x.name || x.email || ""]));
  const people = nm(input.profiles), projects = nm(input.projects), categories = nm(input.categories), wallets = nm(input.wallets);
  const live = input.expenses.filter((e) => e.status !== "reversed");
  const total = (rows: Array<Record<string, unknown>>, key = "amount") => rows.reduce((a, r) => a + Math.round(Number(r[key] ?? 0) * 100), 0) / 100;
  const part = (rate: 0 | 15 | null, k: "taxable" | "vat" | "total") => live.flatMap(vatParts).filter((p) => p.rate === rate).reduce((a, p) => a + p[k], 0) / 100;
  const cash = (input.cashMoves ?? []).filter((c) => c.status === "posted");
  const cashOf = (k: string) => cash.filter((c) => c.kind === k);
  const CASH_KIND: Record<string, string> = { withdrawal: "Withdrawn from card", deposit: "Put back on card", handover: "Handed to office" };
  return [
    {
      name: "Summary",
      columns: [
        { header: "Item", key: "k", width: 34 },
        { header: "SAR", key: "v", money: true },
        { header: "Count", key: "n", width: 10 },
      ],
      rows: [
        { k: input.title },
        { k: "Transfers in", v: total(input.topups.filter((t) => t.status === "posted")), n: input.topups.filter((t) => t.status === "posted").length },
        { k: "Spent (card)", v: total(live.filter((e) => e.paid_by === "card")), n: live.filter((e) => e.paid_by === "card").length },
        { k: "Spent (cash)", v: total(live.filter((e) => e.paid_by === "cash")), n: live.filter((e) => e.paid_by === "cash").length },
        { k: "Spent (total)", v: total(live), n: live.length },
        { k: "Taxable at 15%", v: part(15, "taxable") },
        { k: "VAT (15%)", v: total(live, "vat_amount") },
        { k: "0% VAT (with invoice)", v: part(0, "taxable") },
        { k: "No invoice (no VAT)", v: part(null, "total") },
        { k: "Not checked yet", v: total(live.filter((e) => !e.checked_by)), n: live.filter((e) => !e.checked_by).length },
        { k: "Reversed (not counted)", v: total(input.expenses.filter((e) => e.status === "reversed")), n: input.expenses.filter((e) => e.status === "reversed").length },
        { k: "Cash withdrawn from cards", v: total(cashOf("withdrawal")), n: cashOf("withdrawal").length },
        { k: "Cash put back on cards", v: total(cashOf("deposit")), n: cashOf("deposit").length },
        { k: "Cash handed to office", v: total(cashOf("handover")), n: cashOf("handover").length },
      ],
    },
    {
      name: "Wallets",
      columns: [
        { header: "Wallet", key: "name", width: 24 },
        { header: "Holder", key: "custodian_name", width: 22 },
        { header: "ID", key: "external_id", width: 16 },
        { header: "Brought forward", key: "opening_balance", money: true },
        { header: "Transfers in", key: "topups_total", money: true },
        { header: "Spent card", key: "spent_card", money: true },
        { header: "Spent cash", key: "spent_cash", money: true },
        { header: "Cash handed back", key: "handed_over", money: true },
        { header: "Balance now", key: "available_balance", money: true },
        { header: "On card", key: "card_balance", money: true },
        { header: "Cash in hand", key: "cash_in_hand", money: true },
      ],
      rows: input.balances,
    },
    {
      name: "Expenses",
      columns: [
        { header: "Date", key: "expense_date", width: 12 },
        { header: "Month", key: "month", width: 9 },
        { header: "ID", key: "external_id", width: 16 },
        { header: "Staff", key: "person" },
        { header: "Wallet", key: "wallet" },
        { header: "Paid by", key: "paid_by", width: 8 },
        { header: "Project", key: "project", width: 24 },
        { header: "Work order", key: "work_order", width: 14 },
        { header: "Category", key: "category" },
        { header: "Vendor", key: "vendor" },
        { header: "Vendor VAT no.", key: "vendor_vat_number" },
        { header: "Invoice no.", key: "invoice_number" },
        { header: "Remarks", key: "description", width: 34 },
        { header: "VAT %", key: "rate", width: 11 },
        { header: "Taxable", key: "taxable", money: true },
        { header: "VAT", key: "vat", money: true },
        { header: "Total", key: "total", money: true },
        { header: "Status", key: "status", width: 10 },
        { header: "Checked by", key: "checker" },
        { header: "Check note", key: "check_note", width: 24 },
        { header: "Bill file", key: "bill", width: 30 },
      ],
      // a bill with 15% and 0% items gets one row per rate; Total still adds up to the bill
      rows: input.expenses.flatMap((e) => vatParts(e).map((p) => ({
        ...e,
        // no invoice: no VAT columns at all, only the total
        rate: p.rate === null ? "No invoice" : `${p.rate}%`,
        taxable: p.rate === null ? null : p.taxable / 100,
        vat: p.rate === null ? null : p.vat / 100,
        total: p.total / 100,
        month: String(e.period_month ?? "").slice(0, 7),
        person: people.get(e.submitted_by as string),
        wallet: wallets.get(e.wallet_id as string),
        project: (e.project_name as string) || projects.get(e.project_id as string) || "",
        work_order: input.projects.find((p) => p.id === e.project_id)?.code ?? "",
        category: categories.get(e.category_id as string),
        checker: e.checked_by ? people.get(e.checked_by as string) : "",
        status: e.status === "reversed" ? `reversed: ${e.reversal_reason ?? ""}` : "saved",
        bill: e.invoice_path && input.invoiceName ? input.invoiceName(e) : e.invoice_path ? "yes" : "",
      }))),
    },
    {
      name: "Transfers in",
      columns: [
        { header: "Date", key: "transfer_date", width: 12 },
        { header: "Month", key: "month", width: 9 },
        { header: "ID", key: "external_id", width: 16 },
        { header: "Wallet", key: "wallet", width: 22 },
        { header: "Method", key: "method" },
        { header: "Reference", key: "reference" },
        { header: "Notes", key: "notes", width: 28 },
        { header: "Amount", key: "amount", money: true },
        { header: "Status", key: "status", width: 10 },
      ],
      rows: input.topups.map((t) => ({ ...t, month: String(t.period_month ?? "").slice(0, 7), wallet: wallets.get(t.wallet_id as string) })),
    },
    {
      name: "Cash",
      columns: [
        { header: "Date", key: "move_date", width: 12 },
        { header: "Entered", key: "entered", width: 12 },
        { header: "Month", key: "month", width: 9 },
        { header: "ID", key: "external_id", width: 16 },
        { header: "Wallet", key: "wallet", width: 22 },
        { header: "What", key: "what", width: 20 },
        { header: "Notes", key: "notes", width: 28 },
        { header: "Amount", key: "amount", money: true },
        { header: "Status", key: "status", width: 10 },
      ],
      rows: (input.cashMoves ?? []).map((c) => ({
        ...c,
        entered: c.created_at ? new Date(String(c.created_at)).toLocaleDateString("en-CA", { timeZone: "Asia/Riyadh" }) : "",
        month: String(c.period_month ?? "").slice(0, 7),
        wallet: wallets.get(c.wallet_id as string),
        what: CASH_KIND[String(c.kind)] ?? c.kind,
        status: c.status === "reversed" ? `reversed: ${c.reversal_reason ?? ""}` : "saved",
      })),
    },
  ];
}
