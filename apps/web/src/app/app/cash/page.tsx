"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { formatSar, monthOf, parseAmount, toDecimalString, type CashMove, type CashMoveKind, type WalletBalance } from "@expresscash/shared";
import { useApp } from "@/lib/app-context";
import { supabase, must } from "@/lib/supabase";
import { Wordmark, today } from "@/components/ui";

export default function CashPage() {
  return (
    <Suspense>
      <CashMoveForm />
    </Suspense>
  );
}

/**
 * Cash taken out of the card, or cash given back. Withdrawals are entered the same day; the bank
 * statement upload later flags any that were entered late.
 */
function CashMoveForm() {
  const { t, profile } = useApp();
  const router = useRouter();
  const params = useSearchParams();
  const editId = params.get("id");   // correcting an entry already saved
  const [original, setOriginal] = useState<CashMove | null>(null);
  const isReturn = params.get("kind") === "return";
  const [wallet, setWallet] = useState<WalletBalance | null>(null);
  const [kind, setKind] = useState<CashMoveKind>(isReturn ? "deposit" : "withdrawal");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today());
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!profile) return;
    (async () => {
      try {
        const sb = supabase();
        if (editId) {
          const row = must(await sb.from("cash_moves").select("*").eq("id", editId).maybeSingle()) as CashMove | null;
          if (!row) throw new Error("Entry not found");
          setOriginal(row);
          setKind(row.kind);
          setAmount(String(row.amount));
          setDate(row.move_date);
          setNotes(row.notes ?? "");
          setWallet(must(await sb.from("wallet_balances").select("*").eq("wallet_id", row.wallet_id).maybeSingle()) as WalletBalance | null);
          return;
        }
        const r = await sb.from("wallet_balances").select("*").eq("custodian_id", profile.id).eq("active", true).maybeSingle();
        setWallet(must(r) as WalletBalance | null);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, [profile, editId]);
  const close = () => (profile?.role === "custodian" || !editId ? router.push("/app") : router.back());

  // when correcting, the saved entry is already in the balance: take it out to compare
  const sign = (k: CashMoveKind) => (k === "withdrawal" ? 1 : -1);
  const nowInHand = Number(wallet?.cash_in_hand ?? 0);
  const inHand = nowInHand - (original ? sign(original.kind) * Number(original.amount) : 0);
  const halalas = parseAmount(amount);
  const late = date < today();
  const tooMuch = kind !== "withdrawal" && halalas !== null && halalas > Math.round(inHand * 100);

  async function save() {
    setError(null);
    if (!wallet) return setError("No wallet is assigned to you.");
    if (!halalas || halalas <= 0) return setError(t("invalidAmount"));
    if (kind !== "withdrawal" && !notes.trim() && kind === "handover") return setError("Say who you handed the cash to.");
    if (!navigator.onLine) return setError("You are offline. Cash entries need a connection; try again when you are back online.");
    setBusy(true);
    try {
      if (original) {
        must(await supabase().from("cash_moves").update({
          kind,
          amount: toDecimalString(halalas),
          move_date: date,
          ...(monthOf(date) !== monthOf(original.move_date) ? { period_month: monthOf(date) } : {}),
          notes: notes.trim() || null,
        }).eq("id", original.id).select().single());
        setDone(true);
        return;
      }
      must(await supabase().from("cash_moves").insert({
        client_id: crypto.randomUUID(),
        wallet_id: wallet.wallet_id,
        kind,
        amount: toDecimalString(halalas),
        move_date: date,
        notes: notes.trim() || null,
      }));
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="phone">
        <header><Wordmark /></header>
        <div className="card" style={{ textAlign: "center", display: "grid", gap: 8 }}>
          <div style={{ fontSize: 48 }}>✓</div>
          <strong>{original ? "Correction saved" : kind === "withdrawal" ? "Refill saved: added to your cash" : "Return saved"}</strong>
          <div className="muted">{formatSar(halalas ?? 0, { halalas: true })}</div>
        </div>
        <button className="bigbtn" onClick={close}>Done</button>
      </div>
    );
  }

  return (
    <div className="phone">
      <header>
        <Wordmark />
        <button className="linkbtn" onClick={close}>✕</button>
      </header>
      <h1>{editId ? "✏️ Correct cash entry" : isReturn ? `↩ ${t("returnCash")}` : `🏧 ${t("cashWithdrawal")}`}</h1>
      {original?.checked_by && profile?.role === "custodian" && (
        <div className="muted small">Accounts already checked this. If you correct it, it goes back to them to check again.</div>
      )}
      <div className="muted">
        {t("cashInHand")}: <b>{wallet ? formatSar(nowInHand) : "…"}</b>
      </div>

      {editId && (
        <div className="choices">
          <button className={`choice${kind === "withdrawal" ? " on" : ""}`} onClick={() => setKind("withdrawal")}>🏧 {t("cashWithdrawal")}</button>
          <button className={`choice${kind === "deposit" ? " on" : ""}`} onClick={() => setKind("deposit")}>💳 Put back on the card</button>
          <button className={`choice${kind === "handover" ? " on" : ""}`} onClick={() => setKind("handover")}>🏢 Handed to the office</button>
        </div>
      )}
      {isReturn && !editId && (
        <div className="choices">
          <button className={`choice${kind === "deposit" ? " on" : ""}`} onClick={() => setKind("deposit")}>
            💳 Put back on the card
            <div className="small">Deposited at an ATM or branch. Your wallet total stays the same.</div>
          </button>
          <button className={`choice${kind === "handover" ? " on" : ""}`} onClick={() => setKind("handover")}>
            🏢 Handed to the office
            <div className="small">Given to accounts in person. Your wallet total goes down.</div>
          </button>
        </div>
      )}

      <label className="field">
        {t("amount")}
        <input className="amount" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      {isReturn && inHand > 0 && (
        <button className="linkbtn" style={{ justifySelf: "start" }} onClick={() => setAmount(inHand.toFixed(2))}>All of it ({formatSar(inHand)})</button>
      )}
      {tooMuch && <div className="banner">That is more than the cash in hand the app shows. Check the amount.</div>}

      <label className="field">
        {t("date")}
        <input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
      </label>
      {kind === "withdrawal" && !editId && (
        late ? (
          <div className="banner warn">⚠ Withdrawals should be entered the same day. This one will be marked as entered late.</div>
        ) : (
          <div className="muted small">Enter every withdrawal on the day you take it out. Spend cash within 4 days or return it.</div>
        )
      )}

      <label className="field">
        {kind === "handover" ? "Handed to (name)" : t("notes")}
        <input value={notes} placeholder={kind === "handover" ? "e.g. Rafeeq, accounts" : "Optional"} onChange={(e) => setNotes(e.target.value)} />
      </label>

      {error && <div className="banner" style={{ color: "var(--danger)" }}>{error}</div>}
      <button className="bigbtn" disabled={busy || !wallet || (!!editId && !original)} onClick={save}>{busy ? "Saving…" : t("save")}</button>
    </div>
  );
}
