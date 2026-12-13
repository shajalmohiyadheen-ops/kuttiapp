"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useApp } from "@/lib/app-context";
import { supabase } from "@/lib/supabase";
import type { MessageKey, UserRole } from "@expresscash/shared";
import { ErrorText, Field, ThemeToggle, Wordmark } from "./ui";
import { Bell, flagItems, useFlags } from "./bell";
import { BirthdayLayer, openBirthday } from "./birthday";

const NAV: Array<{ href: string; key: MessageKey; roles: UserRole[] }> = [
  { href: "/tracker", key: "projectTracker", roles: ["admin", "accounts"] },
  { href: "/", key: "dashboard", roles: ["admin", "accounts"] },
  { href: "/review", key: "checkBills", roles: ["admin", "accounts"] },
  { href: "/expenses", key: "expenses", roles: ["admin", "accounts"] },
  { href: "/topups", key: "topups", roles: ["admin", "accounts"] },
  { href: "/bank", key: "bankStatements", roles: ["admin", "accounts"] },
  { href: "/cash", key: "cashMoves", roles: ["admin", "accounts"] },
  { href: "/close", key: "closeMonth", roles: ["admin", "accounts"] },
  { href: "/reconciliation", key: "reconciliation", roles: ["admin"] },
  { href: "/wallets", key: "wallets", roles: ["admin"] },
  { href: "/projects", key: "projects", roles: ["admin", "accounts"] },
  { href: "/categories", key: "categories", roles: ["admin", "accounts"] },
  { href: "/users", key: "users", roles: ["admin"] },
  { href: "/invite", key: "invite", roles: ["admin"] },
  { href: "/settings", key: "settings", roles: ["admin"] },
  { href: "/audit", key: "auditLog", roles: ["admin", "accounts"] },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const { ready, session, profile, t, recovering } = useApp();
  const path = usePathname();
  const router = useRouter();
  const isPhoneApp = path.startsWith("/app");
  const [menuOpen, setMenuOpen] = useState(false);

  // Staff always use the phone screens; admins and accounts can open them too.
  useEffect(() => {
    if (profile?.role === "custodian" && !isPhoneApp) router.replace("/app");
  }, [profile, isPhoneApp, router]);

  usePhoneTableLabels();

  if (!ready) return null;
  // the install guide is opened from the invite QR code, before the person has signed in
  if (path.startsWith("/app/install")) return <>{children}</>;
  if (!session) return <Login />;
  if (recovering) return <SetNewPassword />;
  if (!profile) return <div className="main muted">…</div>;
  if (!profile.active) {
    return (
      <div className="login panel">
        <p>This account is switched off. Ask your admin to switch it back on.</p>
        <button onClick={() => supabase().auth.signOut()}>{t("signOut")}</button>
      </div>
    );
  }
  if (isPhoneApp)
    return (
      <>
        {children}
        <BirthdayLayer />
      </>
    );
  if (profile.role === "custodian") return null;

  const items = NAV.filter((n) => n.roles.includes(profile.role));
  return (
    <div className="layout">
      <nav className={`nav${menuOpen ? " open" : ""}`} onClick={(e) => (e.target as HTMLElement).closest("a") && setMenuOpen(false)}>
        <div className="brand">
          <Wordmark />
          <button className="menu-btn" aria-label="Menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>☰</button>
        </div>
        {items.map((n) => (
          <Link key={n.href} href={n.href} className={(n.href === "/" ? path === "/" : path.startsWith(n.href)) ? "active" : undefined}>
            {t(n.key)}
          </Link>
        ))}
        <Link href="/app">📱 Phone view</Link>
        <div className="spacer" />
        <ThemeToggle />
        <div className="who">
          {profile.full_name || profile.email}
          <br />
          {t(profile.role)}
        </div>
        <a href="#" onClick={(e) => (e.preventDefault(), openBirthday())}>
          🎂 My birthday
        </a>
        <a href="#" onClick={(e) => (e.preventDefault(), supabase().auth.signOut())}>
          {t("signOut")}
        </a>
      </nav>
      <main className="main">
        <div className="topbar">
          <AdminBell />
        </div>
        {children}
      </main>
      <BirthdayLayer />
    </div>
  );
}

function AdminBell() {
  const flags = useFlags();
  const resets = useResetRequests();
  const { name } = useApp();
  const items = [
    ...resets.map((r) => ({ id: `reset-${r.user_id}`, icon: "🔑", text: `${name("profiles", r.user_id)} asked for a password reset`, href: "/users", tone: "warn" as const })),
    ...flagItems(flags),
  ];
  return <Bell items={items} />;
}

/** Open "Forgot password?" requests. Only admins can read them; everyone else gets an empty list. */
export function useResetRequests(): Array<{ user_id: string; requested_at: string }> {
  const { profile } = useApp();
  const [rows, setRows] = useState<Array<{ user_id: string; requested_at: string }>>([]);
  useEffect(() => {
    if (profile?.role !== "admin") return;
    let live = true;
    const load = () =>
      supabase()
        .from("password_reset_requests")
        .select("user_id, requested_at")
        .is("done_at", null)
        .order("requested_at")
        .then(({ data }) => live && setRows(data ?? [])); // before the migration is run the table is missing: show nothing
    load();
    const timer = setInterval(load, 60_000);
    return () => ((live = false), clearInterval(timer));
  }, [profile?.role]);
  return rows;
}

function Login() {
  const { t } = useApp();
  // the invite link carries the person's email so they only type the password
  const [email, setEmail] = useState(() => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("email") ?? ""));
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  if (forgot) return <ForgotPassword email={email} onBack={(e) => (setEmail(e), setForgot(false))} />;
  return (
    <form
      className="login panel"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const { error } = await supabase().auth.signInWithPassword({ email: email.trim(), password });
        setBusy(false);
        if (error) setError(error.message === "Invalid login credentials" ? "Wrong email or password. Tap \u201cForgot password?\u201d below to reset it." : error.message);
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="xc-hero" src="/bp-wordmark.jpg" alt="Black Panther" />
      <div style={{ display: "grid", gap: 14 }}>
        <Field label={t("email")}>
          <input type="email" inputMode="email" autoCapitalize="none" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </Field>
        <Field label={t("password")}>
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <ErrorText error={error} />
        <button className="primary big" disabled={busy}>{t("signIn")}</button>
        <p className="small" style={{ textAlign: "center", margin: 0 }}>
          <a href="#" onClick={(e) => (e.preventDefault(), setForgot(true))}>Forgot password?</a>
        </p>
        <ThemeToggle />
      </div>
    </form>
  );
}

/** Emails a reset link and lets the admins know (bell + Users page). */
function ForgotPassword({ email: initial, onBack }: { email: string; onBack: (email: string) => void }) {
  const { t } = useApp();
  const [email, setEmail] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<null | { emailError: string | null }>(null);
  return (
    <form
      className="login panel"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const address = email.trim().toLowerCase();
        const [mail] = await Promise.allSettled([
          // the link brings them back to the app signed in, where Shell asks for a new password
          supabase().auth.resetPasswordForEmail(address, { redirectTo: `${window.location.origin}/` }),
          fetch("/api/password-reset", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: address }) }),
        ]);
        setBusy(false);
        const emailError = mail.status === "rejected" ? String(mail.reason) : mail.value.error?.message ?? null;
        setSent({ emailError });
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="xc-hero" src="/bp-wordmark.jpg" alt="Black Panther" />
      <div style={{ display: "grid", gap: 14 }}>
        <h2 style={{ margin: 0 }}>Reset your password</h2>
        {sent ? (
          sent.emailError ? (
            <p>
              The email could not be sent right now ({sent.emailError}). Your admin has been told and can reset your password for you.
            </p>
          ) : (
            <p>
              If <strong>{email.trim()}</strong> has an account, a reset link is on its way. Open it on this device. Check your spam folder too. Your admin has also been told, in
              case the email doesn&apos;t arrive.
            </p>
          )
        ) : (
          <>
            <p className="muted small" style={{ margin: 0 }}>Enter your email. We&apos;ll send you a link to choose a new password.</p>
            <Field label={t("email")}>
              <input type="email" inputMode="email" autoCapitalize="none" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </Field>
            <button className="primary big" disabled={busy}>Send reset link</button>
          </>
        )}
        <p className="small" style={{ textAlign: "center", margin: 0 }}>
          <a href="#" onClick={(e) => (e.preventDefault(), onBack(email))}>Back to sign in</a>
        </p>
      </div>
    </form>
  );
}

/** Shown after opening the link in a reset email: the person is signed in and picks a new password. */
function SetNewPassword() {
  const { endRecovery } = useApp();
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="login panel"
      onSubmit={async (e) => {
        e.preventDefault();
        if (password.length < 8) return setError("Use at least 8 characters.");
        if (password !== again) return setError("The two passwords don't match.");
        setBusy(true);
        setError(null);
        const { error } = await supabase().auth.updateUser({ password });
        if (error) {
          setBusy(false);
          return setError(error.message);
        }
        await supabase().rpc("finish_password_reset"); // closes the request the admin sees; fine if it fails
        setBusy(false);
        endRecovery();
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="xc-hero" src="/bp-wordmark.jpg" alt="Black Panther" />
      <div style={{ display: "grid", gap: 14 }}>
        <h2 style={{ margin: 0 }}>Choose a new password</h2>
        <Field label="New password">
          <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <Field label="New password again">
          <input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required />
        </Field>
        <ErrorText error={error} />
        <button className="primary big" disabled={busy}>Save new password</button>
        <p className="small" style={{ textAlign: "center", margin: 0 }}>
          <a href="#" onClick={(e) => (e.preventDefault(), endRecovery(), supabase().auth.signOut())}>Cancel and sign out</a>
        </p>
      </div>
    </form>
  );
}

/** Wrap role-only page content. RLS enforces this anyway; this just avoids empty screens. */
export function RequireRole({ roles, children }: { roles: UserRole[]; children: React.ReactNode }) {
  const { profile } = useApp();
  if (!profile || !roles.includes(profile.role)) return <p className="muted">You don&apos;t have access to this page.</p>;
  return <>{children}</>;
}

/**
 * On phones, tables are shown as stacked rows (see globals.css). Each cell needs its column name
 * to show beside the value, so copy the header text onto every cell as data-label.
 */
function usePhoneTableLabels() {
  useEffect(() => {
    const label = () => {
      document.querySelectorAll<HTMLTableElement>(".table-wrap table").forEach((table) => {
        const heads = Array.from(table.querySelectorAll("thead th")).map((th) => th.textContent?.trim() ?? "");
        table.querySelectorAll("tbody tr").forEach((tr) => {
          let col = 0;
          Array.from(tr.children).forEach((cell) => {
            const td = cell as HTMLTableCellElement;
            const want = td.colSpan > 1 ? "" : heads[col] ?? "";
            if (td.dataset.label !== want) td.dataset.label = want;
            col += td.colSpan || 1;
          });
        });
      });
    };
    label();
    const obs = new MutationObserver(label);
    obs.observe(document.body, { childList: true, subtree: true });
    return () => obs.disconnect();
  }, []);
}
