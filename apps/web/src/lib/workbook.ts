// Excel building shared by the browser downloads and the weekly email job.

export interface Sheet {
  name: string;
  columns: Array<{ header: string; key: string; width?: number; money?: boolean }>;
  rows: Array<Record<string, unknown>>;
}

/** Money columns are real numbers with 2 decimals so totals work in Excel. */
export async function buildWorkbook(sheets: Sheet[]): Promise<ArrayBuffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Express Cash";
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

/**
 * Taxable value of an expense: the total minus VAT, for bills that carry VAT.
 * Bills with no VAT (labour, exempt items) are not taxable, so 0.
 */
export function taxableOf(e: Record<string, unknown>): number {
  const total = Math.round(Number(e.amount ?? 0) * 100);
  const vat = Math.round(Number(e.vat_amount ?? 0) * 100);
  return vat > 0 ? (total - vat) / 100 : 0;
}

interface Named {
  id: string;
  name?: string;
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
        { k: "Taxable (bills with VAT, excl. VAT)", v: live.reduce((a, e) => a + Math.round(taxableOf(e) * 100), 0) / 100 },
        { k: "VAT", v: total(live, "vat_amount") },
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
        { header: "Category", key: "category" },
        { header: "Vendor", key: "vendor" },
        { header: "Vendor VAT no.", key: "vendor_vat_number" },
        { header: "Invoice no.", key: "invoice_number" },
        { header: "Remarks", key: "description", width: 34 },
        { header: "Taxable", key: "taxable", money: true },
        { header: "VAT", key: "vat_amount", money: true },
        { header: "Total", key: "amount", money: true },
        { header: "Status", key: "status", width: 10 },
        { header: "Checked by", key: "checker" },
        { header: "Check note", key: "check_note", width: 24 },
        { header: "Bill file", key: "bill", width: 30 },
      ],
      rows: input.expenses.map((e) => ({
        ...e,
        month: String(e.period_month ?? "").slice(0, 7),
        taxable: taxableOf(e),
        person: people.get(e.submitted_by as string),
        wallet: wallets.get(e.wallet_id as string),
        project: (e.project_name as string) || projects.get(e.project_id as string) || "",
        category: categories.get(e.category_id as string),
        checker: e.checked_by ? people.get(e.checked_by as string) : "",
        status: e.status === "reversed" ? `reversed: ${e.reversal_reason ?? ""}` : "saved",
        bill: e.invoice_path && input.invoiceName ? input.invoiceName(e) : e.invoice_path ? "yes" : "",
      })),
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
