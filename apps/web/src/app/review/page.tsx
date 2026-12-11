"use client";

import { useState } from "react";
import { fromDb, hasNoInvoice, type Expense } from "@expresscash/shared";
import { VatSplitLine } from "@/components/vat-split";
import { useApp } from "@/lib/app-context";
import { supabase, must } from "@/lib/supabase";
import { RequireRole } from "@/components/shell";
import { ExpenseDetail } from "@/components/expenses";
import { ErrorText, Money, PaidBy, useAction, useLive, useLoad } from "@/components/ui";

export default function ReviewPage() {
  return (
    <RequireRole roles={["admin", "accounts"]}>
      <Review />
    </RequireRole>
  );
}

type Tab = "todo" | "done";

/**
 * Phone screen for accounts: each bill staff sent, with its photo and what they typed or said,
 * and one tap to mark it checked. Replaces reading bills off WhatsApp and typing them in on a computer.
 */
function Review() {
  const { t, name } = useApp();
  const [tab, setTab] = useState<Tab>("todo");
  const [open, setOpen] = useState<Expense | null>(null);
  const [gone, setGone] = useState<Set<string>>(new Set());
  const action = useAction();

  const list = useLoad(async () => {
    const sb = supabase();
    let q = sb.from("expenses").select("*").eq("status", "recorded");
    q = tab === "todo"
      ? q.is("checked_by", null).order("created_at", { ascending: true })
      : q.not("checked_by", "is", null).order("checked_at", { ascending: false });
    const rows = must(await q.limit(100)) as Expense[];
    const paths = rows.map((r) => r.invoice_path).filter((p): p is string => !!p);
    const urls: Record<string, string> = {};
    if (paths.length) {
      const { data } = await sb.storage.from("invoices").createSignedUrls(paths, 60 * 30);
      for (const s of data ?? []) if (s.path && s.signedUrl) urls[s.path] = s.signedUrl;
    }
    setGone(new Set());
    return { rows, urls };
  }, [tab]);
  useLive(list.reload);

  const rows = (list.data?.rows ?? []).filter((r) => !gone.has(r.id));
  const urls = list.data?.urls ?? {};

  // bill numbers typed on the cards, saved when the bill is ticked
  const [invoiceNos, setInvoiceNos] = useState<Record<string, string>>({});

  async function mark(e: Expense, checked: boolean) {
    const ok = await action.run(async () => {
      const typed = invoiceNos[e.id];
      if (checked && typed !== undefined && typed.trim() !== (e.invoice_number ?? "")) {
        must(await supabase().rpc("set_invoice_number", { p_id: e.id, p_number: typed }));
      }
      must(await supabase().rpc("set_checked", { p_id: e.id, p_checked: checked, p_note: e.check_note }));
      return true;
    });
    if (ok) setGone((g) => new Set(g).add(e.id));
  }

  return (
    <>
      <h1>{t("checkBills")}</h1>
      <div className="seg review-tabs">
        <button className={tab === "todo" ? "primary" : undefined} onClick={() => setTab("todo")}>{t("unchecked")}</button>
        <button className={tab === "done" ? "primary" : undefined} onClick={() => setTab("done")}>{t("checked")}</button>
      </div>
      <ErrorText error={list.error || action.error} />
      {list.data && (
        <p className="muted small">
          {tab === "todo" ? t("billsToCheck", { n: String(rows.length) }) : t("recentlyChecked")} · updates live
        </p>
      )}
      <div className="review-list">
        {rows.map((e) => {
          const url = e.invoice_path ? urls[e.invoice_path] : undefined;
          const isPdf = e.invoice_path?.toLowerCase().endsWith(".pdf");
          return (
            <div key={e.id} className="panel review-card">
              <div className="review-photo">
                {!e.invoice_path ? (
                  <span className="muted small">{t("noBillPhoto")}</span>
                ) : !url ? (
                  <span className="muted">…</span>
                ) : isPdf ? (
                  <a href={url} target="_blank" rel="noreferrer">📄 PDF</a>
                ) : (
                  <a href={url} target="_blank" rel="noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={url} alt={t("invoice")} loading="lazy" />
                  </a>
                )}
              </div>
              <div className="review-info">
                <div className="review-amount">
                  <strong><Money value={e.amount} direction="out" /></strong> <PaidBy value={e.paid_by} />
                </div>
                <div><span className="muted small">{t("project")}:</span> {e.project_name || name("projects", e.project_id) || "—"}</div>
                <div><span className="muted small">{t("category")}:</span> {e.category_id ? name("categories", e.category_id) : "—"}</div>
                {e.vendor && <div><span className="muted small">{t("vendor")}:</span> {e.vendor}</div>}
                <VatSplitLine total={fromDb(e.amount)} vat={fromDb(e.vat_amount)} noInvoice={hasNoInvoice(e)} />
                <div><span className="muted small">{t("remarks")}:</span> {e.description || "—"}</div>
                {tab === "todo" ? (
                  <label className="small">
                    <span className="muted">{t("invoiceNumber")}:</span>{" "}
                    <input
                      value={invoiceNos[e.id] ?? e.invoice_number ?? ""}
                      onChange={(x) => setInvoiceNos({ ...invoiceNos, [e.id]: x.target.value })}
                      placeholder="From the bill"
                      style={{ width: "10em" }}
                    />
                  </label>
                ) : (
                  <div><span className="muted small">{t("invoiceNumber")}:</span> {e.invoice_number || "—"}</div>
                )}
                <div className="muted small">{name("profiles", e.submitted_by)} · {e.expense_date} · {e.external_id}</div>
              </div>
              <div className="review-actions">
                <button onClick={() => setOpen(e)}>{t("details")}</button>
                {tab === "todo" ? (
                  <button className="primary" disabled={action.busy} onClick={() => mark(e, true)}>✓ {t("checked")}</button>
                ) : (
                  <button disabled={action.busy} onClick={() => mark(e, false)}>Untick</button>
                )}
              </div>
            </div>
          );
        })}
        {list.data && rows.length === 0 && <p className="muted">{tab === "todo" ? t("allChecked") : t("noData")}</p>}
      </div>
      {open && <ExpenseDetail expense={open} onClose={() => setOpen(null)} onChanged={() => (setOpen(null), list.reload())} />}
    </>
  );
}
