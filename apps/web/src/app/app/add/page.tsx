"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  formatSar,
  matchProjects,
  monthLabel,
  monthOf,
  parseAmount,
  parseSpokenAmount,
  toDecimalString,
  vatFromInclusive,
  type PaymentMethod,
  type Project,
  type ZatcaInvoice,
} from "@expresscash/shared";
import { useApp } from "@/lib/app-context";
import { compressPhoto, readInvoiceQr, stackPages } from "@/lib/photo";
import { recentChoices, rememberChoices, saveAndSend, type Draft } from "@/lib/drafts";
import { useVoice, voiceAvailable } from "@/lib/voice";
import { MonthSelect, today } from "@/components/ui";
import { VatSplitLine } from "@/components/vat-split";

type Step = "photo" | "pages" | "project" | "amount" | "category" | "paid" | "confirm" | "done";

export default function AddExpense() {
  const { t, lookups, profile } = useApp();
  const router = useRouter();
  const wallet = lookups.wallets.find((w) => w.active && w.custodian_id === profile?.id);
  const projects = lookups.projects.filter((p) => p.active);
  const categories = lookups.categories.filter((c) => c.active);
  const recent = useMemo(() => recentChoices(), []);

  const [step, setStep] = useState<Step>("photo");
  const [photo, setPhoto] = useState<Blob | null>(null);
  // a bill can have several pages: each one is a photo; they are joined into one image when saving
  const [pages, setPages] = useState<Array<{ blob: Blob; url: string }>>([]);
  // "Without bill": no photo, no VAT, never asked for a bill again
  const [noBill, setNoBill] = useState(false);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [qr, setQr] = useState<ZatcaInvoice | null>(null);
  const [reading, setReading] = useState(false);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [projectName, setProjectName] = useState("");
  const [amount, setAmount] = useState("");
  // null = staff haven't touched it: VAT only when there's a bill photo (no bill = no tax invoice = no VAT)
  const [vatTicked, setWithVat] = useState<boolean | null>(null);
  const [categoryId, setCategoryId] = useState("");
  const [paidBy, setPaidBy] = useState<PaymentMethod | "">("");
  const [date, setDate] = useState(today());
  const [month, setMonth] = useState(monthOf(today()));
  const [remarks, setRemarks] = useState("");
  const [vendor, setVendor] = useState("");
  const [invoiceNo, setInvoiceNo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<"sent" | "queued" | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pageRef = useRef<HTMLInputElement>(null);

  const category = categories.find((c) => c.id === categoryId);
  const workOrder = projectId ? projects.find((p) => p.id === projectId)?.code : null;
  const projectLabel = projectName.trim() + (workOrder ? ` · ${/^wo/i.test(workOrder) ? "" : "WO "}${workOrder}` : "");
  const amountH = parseAmount(amount);
  const withVat = !noBill && (vatTicked ?? !!photo);
  const vatH = noBill ? 0 : qr ? parseAmount(qr.vat) : withVat && amountH ? vatFromInclusive(amountH) : 0;

  useEffect(() => () => void (photoUrl && URL.revokeObjectURL(photoUrl)), [photoUrl]);

  async function onPhoto(file: File | undefined, addPage = false) {
    if (!file) return;
    setReading(true);
    setError(null);
    try {
      // the QR code can be on any page: look on each new page until one is found
      const inv = addPage && qr ? null : await readInvoiceQr(file);
      const small = await compressPhoto(file);
      const next = [...(addPage ? pages : []), { blob: small, url: URL.createObjectURL(small) }];
      setPages(next);
      const joined = await stackPages(next.map((p) => p.blob));
      setPhoto(joined);
      setPhotoUrl(URL.createObjectURL(joined));
      if (!addPage || inv) setQr(inv);
      setNoBill(false);
      if (inv) {
        setAmount(inv.total);
        setVendor(inv.sellerName);
        if (inv.date) {
          setDate(inv.date);
          setMonth(monthOf(inv.date));
        }
      }
      setStep("pages");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setReading(false);
    }
  }

  function removePage(i: number) {
    const next = pages.filter((_, j) => j !== i);
    setPages(next);
    if (!next.length) {
      setPhoto(null);
      setPhotoUrl(null);
      setQr(null);
      setStep("photo");
      return;
    }
    stackPages(next.map((p) => p.blob)).then((joined) => (setPhoto(joined), setPhotoUrl(URL.createObjectURL(joined))));
  }

  const back: Partial<Record<Step, Step>> = { pages: "photo", project: pages.length ? "pages" : "photo", amount: "project", category: qr ? "project" : "amount", paid: "category", confirm: "paid" };

  async function submit() {
    if (!profile || !wallet) return;
    setError(null);
    if (!paidBy) return setError(t("cardOrCash"));
    if (amountH === null || amountH <= 0) return setError(t("invalidAmount"));
    // Bill photo, category, project and remarks are all optional: nothing blocks saving.
    const d: Draft = {
      client_id: crypto.randomUUID(),
      saved_at: new Date().toISOString(),
      wallet_id: wallet.id,
      project_id: projectId,
      project_name: projectName.trim(),
      category_id: categoryId || null,
      paid_by: paidBy,
      expense_date: date,
      period_month: month,
      amount: toDecimalString(amountH),
      vat_amount: toDecimalString(vatH ?? 0),
      vendor,
      vendor_vat_number: qr?.vatNumber ?? "",
      invoice_number: invoiceNo,
      description: remarks,
      photo,
    };
    setBusy(true);
    try {
      const r = await saveAndSend(d, profile.id);
      rememberChoices(projectName, categoryId, paidBy);
      setResult(r);
      setStep("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!wallet) {
    return (
      <div className="phone">
        <div className="card">No wallet is assigned to you yet. Ask your admin.</div>
        <button className="btn" onClick={() => router.push("/app")}>{t("back")}</button>
      </div>
    );
  }

  return (
    <div className="phone">
      {step !== "done" && (
        <div className="row">
          <button className="linkbtn" onClick={() => (back[step] ? setStep(back[step]!) : router.push("/app"))}>← {back[step] ? t("back") : t("cancel")}</button>
          <span className="step">{["photo", "project", "amount", "category", "paid", "confirm"].indexOf(step === "pages" ? "photo" : step) + 1} / 6</span>
        </div>
      )}

      {step === "photo" && (
        <>
          <h1>{t("haveBill")}</h1>
          <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => onPhoto(e.target.files?.[0])} />
          <button className="bigbtn" disabled={reading} onClick={() => fileRef.current?.click()}>{reading ? "Reading the bill…" : `📷 ${t("withBill")}`}</button>
          <button className="btn" onClick={() => (setNoBill(true), setPhoto(null), setPhotoUrl(null), setQr(null), setStep("project"))}>🧾 {t("withoutBill")}</button>
          <p className="muted small">If the bill has a Saudi e-invoice QR code, the amount, VAT and shop name are filled in for you.</p>
          {error && <div className="banner" style={{ color: "var(--danger)" }}>{error}</div>}
        </>
      )}

      {step === "pages" && (
        <>
          <h1>{pages.length === 1 ? "Bill photo taken" : `Bill: ${pages.length} pages`}</h1>
          <input ref={pageRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => (onPhoto(e.target.files?.[0], true), (e.target.value = ""))} />
          <div className="pages">
            {pages.map((p, i) => (
              <div key={p.url} className="page-thumb">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={`Page ${i + 1}`} />
                <span>Page {i + 1}</span>
                <button className="linkbtn" aria-label={`Remove page ${i + 1}`} onClick={() => removePage(i)}>✕</button>
              </div>
            ))}
          </div>
          {qr && <div className="small ok">✓ {t("fromInvoice")}: {formatSar(qr.total)}{qr.sellerName ? ` · ${qr.sellerName}` : ""}</div>}
          <button className="btn" disabled={reading} onClick={() => pageRef.current?.click()}>{reading ? "Adding page…" : "➕ Add another page"}</button>
          <button className="bigbtn" disabled={reading} onClick={() => setStep("project")}>{t("next")} →</button>
          {error && <div className="banner" style={{ color: "var(--danger)" }}>{error}</div>}
        </>
      )}

      {step === "project" && (
        <ProjectStep
          projects={projects}
          recent={recent.project_names}
          value={projectName}
          onDone={(name, id) => (setProjectName(name), setProjectId(id), setStep(qr ? "category" : "amount"))}
        />
      )}

      {step === "amount" && <AmountStep value={amount} onDone={(v) => (setAmount(v), setStep("category"))} />}

      {step === "category" && (
        <>
          <h1>{t("whichCategory")}</h1>
          {categories.length === 0 && <div className="banner">{t("noCategories")}</div>}
          <div className="choices">
            {[...categories].sort((a, b) => rank(recent.categories, a.id) - rank(recent.categories, b.id)).map((c) => (
              <button key={c.id} className={`choice${c.id === categoryId ? " on" : ""}`} onClick={() => (setCategoryId(c.id), setStep("paid"))}>
                {c.name}
                {!c.receipt_required && <span className="small muted"> · no bill</span>}
              </button>
            ))}
          </div>
          <button className="btn" onClick={() => (setCategoryId(""), setStep("paid"))}>{t("skip")} →</button>
        </>
      )}

      {step === "paid" && (
        <>
          <h1>{t("cardOrCash")}</h1>
          <div className="twin">
            <button className={`choice${paidBy === "card" ? " on" : ""}`} onClick={() => (setPaidBy("card"), setStep("confirm"))}>💳<br />{t("card")}</button>
            <button className={`choice${paidBy === "cash" ? " on" : ""}`} onClick={() => (setPaidBy("cash"), setStep("confirm"))}>💵<br />{t("cash")}</button>
          </div>
          <p className="muted small">Cash means cash you withdrew from the card.</p>
        </>
      )}

      {step === "confirm" && (
        <>
          <h1>{t("confirmExpense")}</h1>
          <div className="card" style={{ display: "grid", gap: 12 }}>
            <label className="field">
              {t("amount")} (SAR)
              <input className="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </label>
            {noBill ? (
              <div className="small muted">🧾 {t("withoutBill")} · no VAT</div>
            ) : qr ? (
              <div className="small ok">✓ {t("fromInvoice")}: VAT {qr.vat}{qr.sellerName ? ` · ${qr.sellerName}` : ""}</div>
            ) : (
              <label className="row small">
                <span>{t("vatIncluded")}</span>
                <input type="checkbox" checked={withVat} onChange={(e) => setWithVat(e.target.checked)} style={{ width: 24, height: 24 }} />
              </label>
            )}
            {!noBill && (
              <>
                <VatSplitLine total={amountH} vat={vatH} noInvoice={!qr && !invoiceNo.trim()} />
                <label className="field">
                  {t("invoiceNumber")} (optional)
                  <input value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} />
                </label>
              </>
            )}
            <Tap label={t("project")} value={projectLabel || "—"} onClick={() => setStep("project")} />
            <Tap label={t("category")} value={category?.name ?? "—"} onClick={() => setStep("category")} />
            <Tap label={t("paidBy")} value={paidBy === "card" ? `💳 ${t("card")}` : paidBy === "cash" ? `💵 ${t("cash")}` : "—"} onClick={() => setStep("paid")} />
            <label className="field">
              {t("remarksOptional")}
              <textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder={t("remarksHint")} rows={2} />
            </label>
            <div className="twin dates">
              <label className="field">
                {t("date")}
                <input type="date" value={date} onChange={(e) => (setDate(e.target.value), setMonth(monthOf(e.target.value || today())))} />
              </label>
              <label className="field">
                {t("month")}
                <MonthSelect value={month} onChange={setMonth} />
              </label>
            </div>
            {photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="photo" src={photoUrl} alt={t("invoice")} onClick={() => setStep("pages")} />
            ) : noBill ? null : (
              <button className="btn" onClick={() => setStep("photo")}>📷 Add bill photo</button>
            )}
          </div>
          {error && <div className="banner" style={{ color: "var(--danger)" }}>{error}</div>}
          <button className="bigbtn" disabled={busy} onClick={submit}>{busy ? "Saving…" : `✓ ${t("save")}`}</button>
        </>
      )}

      {step === "done" && (
        <>
          <div className="card" style={{ textAlign: "center", padding: 28 }}>
            <div style={{ fontSize: 56 }}>✅</div>
            <h1>{result === "sent" ? t("saved") : "Saved on this phone"}</h1>
            <p className="muted">
              {formatSar(amount)} · {monthLabel(month)}
              <br />
              {result === "queued" ? t("offlineSaved") : "Accounts can see it now."}
            </p>
          </div>
          <button className="bigbtn" onClick={() => window.location.reload()}>📷 Add another</button>
          <button className="btn" onClick={() => router.push("/app")}>Done</button>
        </>
      )}
    </div>
  );
}

function rank(list: string[], id: string) {
  const i = list.indexOf(id);
  return i < 0 ? 99 : i;
}

function Tap({ label, value, onClick }: { label: string; value: string; onClick: () => void }) {
  return (
    <button className="item" onClick={onClick}>
      <span className="sub">{label}</span>
      <span>{value} ›</span>
    </button>
  );
}

/**
 * Project is free text: staff type it or hold the mic and say it. Accounts read it and
 * enter it in Odoo, so nobody has to set up a project list first. If admins did add
 * projects, they show as quick picks. Empty is allowed.
 */
function ProjectStep({ projects, recent, value, onDone }: { projects: Project[]; recent: string[]; value: string; onDone: (name: string, projectId: string | null) => void }) {
  const { t } = useApp();
  const voice = useVoice();
  const [text, setText] = useState(value);
  const hasVoice = typeof window !== "undefined" && voiceAvailable();

  useEffect(() => {
    if (!voice.done || !voice.transcript) return;
    // if the admin keeps a project list, snap to the closest name; otherwise keep what was said
    const m = projects.length ? voice.alternatives.flatMap((a) => matchProjects(a, projects)).sort((a, b) => b.score - a.score)[0] : undefined;
    setText(m ? m.project.name : voice.transcript);
  }, [voice.done, voice.transcript, voice.alternatives, projects]);

  const q = text.trim().toLowerCase();
  // With a project list (uploaded from Excel), staff scroll or search it; recent picks come first.
  const listed = projects.length
    ? [...projects]
        .sort((a, b) => rank(recent, a.name) - rank(recent, b.name) || a.name.localeCompare(b.name))
        .filter((p) => !q || p.name.toLowerCase().includes(q) || (p.code ?? "").toLowerCase().includes(q))
    : [];
  const picks = projects.length ? [] : recent.slice(0, 8);
  const done = () => {
    const name = text.trim().replace(/\s+/g, " ");
    // typed: link to the list only when exactly one entry has that name (a project can have many work orders)
    const matches = projects.filter((p) => p.name.toLowerCase() === name.toLowerCase());
    onDone(name, matches.length === 1 ? matches[0].id : null);
  };

  return (
    <>
      <h1>{t("whichProject")}</h1>
      <p className="muted small">{t("projectHint")}</p>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder={projects.length ? "Search project or work order" : t("projectPlaceholder")} autoFocus={!hasVoice} enterKeyHint="next" onKeyDown={(e) => e.key === "Enter" && done()} />
      {hasVoice && (
        <>
          <button className={`mic${voice.listening ? " on" : ""}`} aria-label={t("holdToTalk")} onPointerDown={voice.start} onPointerUp={voice.stop} onPointerLeave={() => voice.listening && voice.stop()} onContextMenu={(e) => e.preventDefault()}>
            🎤
          </button>
          <div className="muted" style={{ textAlign: "center" }}>{voice.listening ? t("listening") : t("holdToTalk")}</div>
          {voice.done && !voice.transcript && voice.error && voice.error !== "no-speech" && <div className="banner">{t("notHeard")}</div>}
        </>
      )}
      {picks.length > 0 && (
        <div className="choices">
          {picks.map((n) => (
            <button key={n} className={`choice${n.toLowerCase() === q ? " on" : ""}`} onClick={() => setText(n)}>{n}</button>
          ))}
        </div>
      )}
      {projects.length > 0 && (
        <div className="project-list">
          <button className={`choice${!q ? " on" : ""}`} onClick={() => onDone("", null)}>{t("noProject")}</button>
          {listed.map((p) => (
            <button key={p.id} className={`choice${p.name.toLowerCase() === q ? " on" : ""}`} onClick={() => onDone(p.name, p.id)}>
              {p.name}
              {p.code && <div className="small muted">Work order {p.code}</div>}
            </button>
          ))}
          {listed.length === 0 && <div className="muted small">Not in the list. Tap Next to save it as typed.</div>}
        </div>
      )}
      <button className="bigbtn" onClick={done}>{text.trim() ? `${t("next")} →` : `${t("skip")} →`}</button>
    </>
  );
}

function AmountStep({ value, onDone }: { value: string; onDone: (v: string) => void }) {
  const { t } = useApp();
  const voice = useVoice();
  const hasVoice = typeof window !== "undefined" && voiceAvailable();
  const [typed, setTyped] = useState(value);
  const spoken = voice.done ? voice.alternatives.map((a) => parseSpokenAmount(a)).find((n) => n !== null) ?? null : null;

  useEffect(() => {
    if (spoken !== null) setTyped((spoken / 100).toFixed(2));
  }, [spoken]);

  const h = parseAmount(typed);
  return (
    <>
      <h1>{t("howMuch")}</h1>
      <input className="amount" inputMode="decimal" placeholder="0.00" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus={!hasVoice} />
      {hasVoice && (
        <>
          <button className={`mic${voice.listening ? " on" : ""}`} aria-label={t("holdToTalk")} onPointerDown={voice.start} onPointerUp={voice.stop} onPointerLeave={() => voice.listening && voice.stop()} onContextMenu={(e) => e.preventDefault()}>
            🎤
          </button>
          <div className="muted" style={{ textAlign: "center" }}>{voice.listening ? t("listening") : `${t("holdToTalk")} (e.g. “two thousand three hundred”)`}</div>
          {voice.done && voice.transcript && spoken === null && <div className="banner">{t("notHeard")}</div>}
        </>
      )}
      <button className="bigbtn" disabled={h === null || h <= 0} onClick={() => onDone(typed)}>{t("next")} →</button>
    </>
  );
}
