"use client";

import { useRef, useState } from "react";
import { parseProjectRows, type Project } from "@expresscash/shared";
import { useApp } from "@/lib/app-context";
import { supabase, must } from "@/lib/supabase";
import { downloadXlsx } from "@/lib/export";
import { readStatementFile } from "@/lib/statement-file";
import { RequireRole } from "@/components/shell";
import { CrudPage } from "@/components/crud";
import { ErrorText, useAction } from "@/components/ui";

export default function ProjectsPage() {
  const { t } = useApp();
  const [version, setVersion] = useState(0);
  return (
    <RequireRole roles={["admin", "accounts"]}>
      <p className="muted">
        The projects and work orders staff scroll through on their phone when they add an expense. Download the template, paste your project names and
        work orders into it, and upload it. One project can have several work orders, one per row. Uploading again adds new rows and updates changed
        ones; nothing is deleted. Staff can still type a name that isn&apos;t listed, or pick No project. Untick Active when a work order is finished.
      </p>
      <ExcelUpload onDone={() => setVersion((v) => v + 1)} />
      <CrudPage<Project>
        key={version}
        title={t("projects")}
        table="projects"
        order="name"
        defaults={{ active: true }}
        fields={[
          { key: "name", label: "Project name", required: true, placeholder: "e.g. ABB substation" },
          { key: "code", label: "Work order (optional)" },
          { key: "active", label: t("active"), type: "checkbox" },
        ]}
        columns={[
          { label: "Project", render: (p) => p.name },
          { label: "Work order", render: (p) => p.code ?? <span className="muted">—</span> },
        ]}
      />
    </RequireRole>
  );
}

/** Adds new projects and updates existing ones (matched by code, then by name). Nothing is deleted. */
function ExcelUpload({ onDone }: { onDone: () => void }) {
  const { reloadLookups } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState("");
  const action = useAction();

  async function upload(file: File | undefined) {
    if (!file) return;
    setResult("");
    await action.run(async () => {
      const sheets = await readStatementFile(file);
      const rows = parseProjectRows(sheets[0]?.rows ?? []);
      if (!rows.length) throw new Error("No projects found. Use the template: Work order in column A, Project name in column B.");
      const sb = supabase();
      const existing = must(await sb.from("projects").select("id, name, code, active")) as Pick<Project, "id" | "name" | "code" | "active">[];
      const byCode = new Map(existing.filter((p) => p.code).map((p) => [p.code!.toLowerCase(), p]));
      // a row without a work order matches a project of the same name that has none
      const byName = new Map(existing.filter((p) => !p.code).map((p) => [p.name.toLowerCase(), p]));
      let added = 0;
      let updated = 0;
      let same = 0;
      const skipped: string[] = [];
      for (const r of rows) {
        const match = r.code ? byCode.get(r.code.toLowerCase()) : byName.get(r.name.toLowerCase());
        if (!match) {
          const res = await sb.from("projects").insert({ name: r.name, code: r.code, active: true });
          if (res.error) skipped.push(`${r.name}: ${res.error.message}`);
          else added++;
          continue;
        }
        const change: Record<string, unknown> = {};
        if (match.name !== r.name) change.name = r.name;
        if (r.code && match.code !== r.code) change.code = r.code;
        if (!match.active) change.active = true;
        if (!Object.keys(change).length) {
          same++;
          continue;
        }
        const res = await sb.from("projects").update(change).eq("id", match.id);
        if (res.error) skipped.push(`${r.name}: ${res.error.message}`);
        else updated++;
      }
      await reloadLookups();
      onDone();
      setResult(
        `${added} added, ${updated} updated, ${same} already up to date` +
          (skipped.length ? `. Not saved (${skipped.length}): ${skipped.slice(0, 3).join("; ")}${skipped.length > 3 ? "…" : ""}` : ""),
      );
    });
    if (fileRef.current) fileRef.current.value = "";
  }

  return (
    <div className="toolbar">
      <input ref={fileRef} type="file" accept=".xlsx" hidden onChange={(e) => upload(e.target.files?.[0])} />
      <button className="primary" disabled={action.busy} onClick={() => fileRef.current?.click()}>{action.busy ? "Uploading…" : "⬆ Upload projects & work orders (Excel)"}</button>
      <button
        disabled={action.busy}
        onClick={() =>
          action.run(() =>
            downloadXlsx("express-cash-work-orders-template", [
              {
                name: "Work orders",
                columns: [{ header: "Work order", key: "code", width: 16 }, { header: "Project name", key: "name", width: 40 }],
                rows: [{ code: "WO-1001", name: "ABB Dammam substation" }, { code: "WO-1002", name: "ABB Dammam substation" }, { code: "WO-2001", name: "Riyadh fit-out" }],
              },
            ]),
          )
        }
      >
        ⬇ Template
      </button>
      {result && <span className="small">{result}</span>}
      <ErrorText error={action.error} />
    </div>
  );
}
