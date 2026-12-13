"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { isBirthdayToday, maxBirthDay, validBirthday, type Profile } from "@expresscash/shared";
import { useApp } from "@/lib/app-context";
import { supabase, must } from "@/lib/supabase";
import { ErrorText, Field, Modal, today, useAction } from "./ui";

const OPEN_EVENT = "xc:birthday";
const ASK_AGAIN_DAYS = 7;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Open the birthday form from a menu. */
export function openBirthday() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

const laterKey = (id: string) => `xc.bday.later.${id}`;
const wishedKey = (id: string) => `xc.bday.wished.${id}`;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

/**
 * Asks once for the person's birthday (skippable, asks again after a week) and, on their
 * birthday, shows a greeting with confetti the first time they open the app that day.
 * Only pops up by itself on the home screens, so it never covers an expense being entered.
 */
export function BirthdayLayer() {
  const { profile } = useApp();
  const path = usePathname();
  const [mode, setMode] = useState<null | "ask" | "edit" | "party">(null);
  const home = path === "/app" || !path.startsWith("/app");

  useEffect(() => {
    const open = () => setMode("edit");
    window.addEventListener(OPEN_EVENT, open);
    return () => window.removeEventListener(OPEN_EVENT, open);
  }, []);

  useEffect(() => {
    if (!profile || !home) return;
    if (isBirthdayToday(profile.birth_day, profile.birth_month)) {
      if (read(wishedKey(profile.id)) !== today()) setMode((m) => m ?? "party");
      return;
    }
    // null = not given yet; undefined = the database hasn't got the column yet, so don't ask
    if (profile.birth_day === null && Date.now() > Number(read(laterKey(profile.id)) ?? 0)) setMode((m) => m ?? "ask");
  }, [profile, home]);

  if (!profile || !mode) return null;
  if (mode === "party") return <Celebration profile={profile} onClose={() => setMode(null)} />;
  return (
    <BirthdayForm
      first={mode === "ask"}
      onLater={() => {
        if (mode === "ask") write(laterKey(profile.id), String(Date.now() + ASK_AGAIN_DAYS * 86400000));
        setMode(null);
      }}
      onSaved={(p) => setMode(isBirthdayToday(p.birth_day, p.birth_month) && read(wishedKey(p.id)) !== today() ? "party" : null)}
    />
  );
}

function BirthdayForm({ first, onLater, onSaved }: { first: boolean; onLater: () => void; onSaved: (p: Profile) => void }) {
  const { profile, setMyProfile } = useApp();
  const [day, setDay] = useState(profile?.birth_day ? String(profile.birth_day) : "");
  const [month, setMonth] = useState(profile?.birth_month ? String(profile.birth_month) : "");
  const action = useAction();
  const days = month ? maxBirthDay(Number(month)) : 31;

  async function save(d: number | null, m: number | null) {
    if (!profile) return;
    if (d !== null && m !== null && !validBirthday(d, m)) return action.setError("Pick a day and a month.");
    const saved = await action.run(
      async () => must(await supabase().from("profiles").update({ birth_day: d, birth_month: m }).eq("id", profile.id).select().single()) as Profile,
    );
    if (saved) {
      setMyProfile(saved);
      onSaved(saved);
    }
  }

  return (
    <Modal title="🎂 When is your birthday?" onClose={onLater}>
      <p className="muted" style={{ marginTop: 0 }}>
        {first ? "So we can wish you on your special day. " : ""}Only the day and month, no year.
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 12, maxWidth: 420 }}>
        <Field label="Day">
          <select value={day} onChange={(e) => setDay(e.target.value)}>
            <option value="">—</option>
            {Array.from({ length: days }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Month">
          <select
            value={month}
            onChange={(e) => {
              setMonth(e.target.value);
              if (e.target.value && Number(day) > maxBirthDay(Number(e.target.value))) setDay("");
            }}
          >
            <option value="">—</option>
            {MONTHS.map((name, i) => (
              <option key={name} value={i + 1}>
                {name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <ErrorText error={action.error} />
      <div className="actions" style={{ marginTop: 16 }}>
        {!first && profile?.birth_day ? (
          <button className="linkbtn" disabled={action.busy} onClick={() => save(null, null)}>
            Remove
          </button>
        ) : null}
        <button disabled={action.busy} onClick={onLater}>
          {first ? "Not now" : "Cancel"}
        </button>
        <button className="primary" disabled={action.busy || !day || !month} onClick={() => save(Number(day), Number(month))}>
          Save
        </button>
      </div>
    </Modal>
  );
}

function Celebration({ profile, onClose }: { profile: Profile; onClose: () => void }) {
  const first = (profile.full_name || profile.email || "").trim().split(/[\s@]/)[0] || "friend";
  useEffect(() => {
    write(wishedKey(profile.id), today());
    try {
      navigator.vibrate?.([90, 60, 90, 60, 180]);
    } catch {}
  }, [profile.id]);
  return (
    <div className="bday" role="dialog" aria-label="Happy birthday" onClick={onClose}>
      <Confetti />
      <div className="bday-card" onClick={(e) => e.stopPropagation()}>
        <div className="bday-cake" aria-hidden>🎂</div>
        <h2>Happy Birthday, {first}!</h2>
        <p className="bday-ml" lang="ml">ജന്മദിനാശംസകൾ</p>
        <p>Wishing you a wonderful year ahead. Thank you for everything you do.</p>
        <p className="muted small">With love, the Black Panther team</p>
        <button className="primary big" onClick={onClose}>Thank you 🎉</button>
      </div>
    </div>
  );
}

/** Light canvas confetti: a few seconds of falling paper, no libraries. Skipped for reduced motion. */
function Confetti() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.scale(dpr, dpr);
    const colors = ["#ff4d6d", "#ffd166", "#06d6a0", "#4cc9f0", "#b388ff", "#ff9f1c"];
    const bits = Array.from({ length: Math.min(160, Math.round(w / 3)) }, (_, i) => ({
      x: Math.random() * w,
      y: -20 - Math.random() * h * 0.8,
      vx: (Math.random() - 0.5) * 2.2,
      vy: 2 + Math.random() * 3.5,
      r: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.3,
      s: 6 + Math.random() * 7,
      c: colors[i % colors.length],
    }));
    const end = performance.now() + 5000;
    let raf = 0;
    const tick = (now: number) => {
      ctx.clearRect(0, 0, w, h);
      for (const b of bits) {
        b.x += b.vx + Math.sin((now + b.s * 100) / 400) * 0.6;
        b.y += b.vy;
        b.r += b.vr;
        if (b.y > h + 20 && now < end - 1500) b.y = -20; // keep it raining, then let it fall away
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.r);
        ctx.fillStyle = b.c;
        ctx.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2);
        ctx.restore();
      }
      if (now < end) raf = requestAnimationFrame(tick);
      else ctx.clearRect(0, 0, w, h);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="bday-confetti" aria-hidden />;
}
