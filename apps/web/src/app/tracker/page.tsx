"use client";

import { useEffect, useRef, useState } from "react";
import { useApp } from "@/lib/app-context";
import { supabase } from "@/lib/supabase";

/*
 * Project tracker (the Black Panther projects module).
 * The tracker page itself is static (public/tracker/index.html). It runs in an iframe and talks to
 * Supabase through the bridge below, so its data sits in tracker_docs behind this app's sign-in and
 * row level security, never in the repository. Only admin and accounts can open it.
 */

type Row = { path: string; data: unknown };
type Snap = { exists: boolean; id: string; data: () => unknown; metadata: { fromCache: boolean } };

function makeBridge(me: { id: string; name: string; isAdmin: boolean }) {
  const db = supabase();
  const cache = new Map<string, unknown>();
  const listeners = new Set<() => void>();
  let loaded = false;
  const notify = () => listeners.forEach((f) => f());
  async function refresh() {
    const { data, error } = await db.from("tracker_docs").select("path, data").neq("path", "seed");
    if (error) throw new Error(error.message);
    cache.clear();
    (data as Row[]).forEach((r) => cache.set(r.path, r.data));
    loaded = true;
    notify();
  }
  const timer = setInterval(() => refresh().catch(() => {}), 20_000);
  refresh().catch(() => {});
  const snapOf = (path: string): Snap => ({
    exists: cache.has(path),
    id: path.split("/").pop() ?? path,
    data: () => structuredClone(cache.get(path)),
    metadata: { fromCache: !loaded },
  });
  const docApi = (path: string) => ({
    async get() {
      const { data } = await db.from("tracker_docs").select("data").eq("path", path).maybeSingle();
      return { exists: !!data, id: path.split("/").pop(), data: () => data?.data, metadata: { fromCache: false } };
    },
    async set(value: unknown) {
      const { error } = await db.from("tracker_docs").upsert({ path, data: value });
      if (error) throw new Error(error.message);
      cache.set(path, structuredClone(value));
      notify();
    },
    onSnapshot(cb: (s: Snap) => void) {
      const f = () => loaded && cb(snapOf(path));
      listeners.add(f);
      f();
      return () => listeners.delete(f);
    },
  });
  const collectionApi = (name: string) => ({
    onSnapshot(cb: (s: { docs: Snap[]; metadata: { fromCache: boolean } }) => void) {
      const f = () => {
        if (!loaded) return;
        const docs = [...cache.keys()].filter((k) => k.startsWith(name + "/") && !k.slice(name.length + 1).includes("/")).map(snapOf);
        cb({ docs, metadata: { fromCache: false } });
      };
      listeners.add(f);
      f();
      return () => listeners.delete(f);
    },
  });
  const api = {
    db: { doc: docApi, collection: collectionApi },
    user: { id: async () => me.id, me: async () => ({ name: me.name }), isOwner: async () => me.isAdmin },
    downloads: {
      async save({ filename, data }: { filename: string; data: Uint8Array }) {
        const url = URL.createObjectURL(new Blob([data as BlobPart]));
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      },
    },
  } as Record<string, unknown>;
  return {
    bridged: true,
    use: async (name: string) => api[name] ?? null, // no "mcp": Gmail sending is a later step in this app
    seed: async () => {
      const { data, error } = await db.from("tracker_docs").select("data").eq("path", "seed").maybeSingle();
      if (error) throw new Error(error.message);
      return data?.data ?? null;
    },
    stop: () => clearInterval(timer),
  };
}

export default function TrackerPage() {
  const { profile } = useApp();
  const [seed, setSeed] = useState<"loading" | "missing" | "ready" | string>("loading");
  const [busy, setBusy] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const isAdmin = profile?.role === "admin";
  const allowed = profile?.role === "admin" || profile?.role === "accounts";

  useEffect(() => {
    if (!profile || !allowed) return;
    const bridge = makeBridge({ id: profile.id, name: profile.full_name || profile.email || "", isAdmin });
    (window as unknown as { __pantherBridge: unknown }).__pantherBridge = bridge;
    supabase()
      .from("tracker_docs")
      .select("path")
      .eq("path", "seed")
      .maybeSingle()
      .then(({ data, error }) => setSeed(error ? error.message : data ? "ready" : "missing"));
    return () => {
      bridge.stop();
      delete (window as unknown as { __pantherBridge?: unknown }).__pantherBridge;
    };
  }, [profile, allowed, isAdmin]);

  async function upload(file: File) {
    setBusy(true);
    try {
      const rows = JSON.parse(await file.text());
      if (!Array.isArray(rows) || !rows.length || !rows[0].uid) throw new Error("This is not the project data file (seed.json).");
      const { error } = await supabase().from("tracker_docs").upsert({ path: "seed", data: rows });
      if (error) throw new Error(error.message);
      setSeed("ready");
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!allowed) return <p className="muted">The project tracker is for admin and accounts.</p>;
  if (seed === "loading") return <p className="muted">…</p>;
  if (seed === "missing")
    return (
      <div className="panel" style={{ maxWidth: 640 }}>
        <h2>Project tracker</h2>
        {isAdmin ? (
          <>
            <p>Load the project data once. Pick the <b>seed.json</b> file you were given. It is stored in the database behind sign-in, not in the code.</p>
            <input type="file" accept="application/json,.json" disabled={busy} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          </>
        ) : (
          <p className="muted">The admin has not loaded the project data yet.</p>
        )}
      </div>
    );
  if (seed !== "ready")
    return (
      <p className="error">
        Could not open the tracker: {seed}. Has the database update <code>20261213000002_project_tracker.sql</code> been run in Supabase?
      </p>
    );
  return (
    <iframe
      ref={frame}
      src="/tracker/index.html"
      title="Project tracker"
      style={{ width: "100%", height: "calc(100vh - 90px)", border: 0, borderRadius: 12, background: "#05050a" }}
    />
  );
}
