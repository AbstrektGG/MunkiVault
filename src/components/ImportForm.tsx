"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { FilePicker } from "./FilePicker";
import { withBase } from "@/lib/base-path";

type Summary = {
  total: number; imported: number; skipped: number; failed: { name: string; reason: string }[];
  byType: Record<string, number>; folders: string[]; extraSecrets: number; multiFolder: number; warnings: string[];
};

// The import form for one app: Keeper, or Bitwarden (and Vaultwarden, which writes the same exports).
export function ImportForm({ source, app, vaults, initialOrg }: { source: "keeper" | "bitwarden"; app: string; vaults: { id: string; name: string }[]; initialOrg: string }) {
  const form = useRef<HTMLFormElement>(null);
  const [preview, setPreview] = useState<Summary | null>(null);
  const [done, setDone] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [orgId, setOrgId] = useState(initialOrg);

  async function send(mode: "preview" | "import") {
    if (!form.current) return;
    const data = new FormData(form.current);
    if (!(data.get("file") instanceof File) || !(data.get("file") as File).size) { setError(`Choose the ${app} export file.`); return; }
    data.set("mode", mode);
    setBusy(true); setError("");
    try {
      const res = await fetch(withBase(`/api/import/${source}`), { method: "POST", body: data });
      const json = (await res.json().catch(() => ({}))) as { summary?: Summary; error?: string };
      if (!res.ok || !json.summary) { setError(json.error ?? "The import failed."); return; }
      if (mode === "preview") { setPreview(json.summary); setDone(null); } else { setDone(json.summary); setPreview(null); }
    } finally { setBusy(false); }
  }

  if (!vaults.length) return <section className="card card-body"><p>You cannot add entries to any vault.</p></section>;

  return (
    <section className="card card-body">
      <h2 style={{ marginBottom: 12 }}>2. Import</h2>
      <form ref={form} className="stack" style={{ gap: 14 }} onSubmit={(e) => { e.preventDefault(); void send(preview ? "import" : "preview"); }}
        onChange={(e) => { if ((e.target as HTMLElement).id !== "skipDuplicates") { setPreview(null); setDone(null); } }}>
        <div className="form-grid">
          <div><label htmlFor="orgId">Import into</label>
            <select id="orgId" name="orgId" value={orgId} onChange={(e) => setOrgId(e.target.value)}>
              {vaults.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select></div>
          <div><label htmlFor="file">{app} export (.json or .csv)</label><FilePicker id="file" name="file" accept=".json,.csv,application/json,text/csv" hint="or drop the .json or .csv export here" /></div>
          <div><label htmlFor="root">Put everything in a folder named</label><input id="root" name="root" type="text" maxLength={100} defaultValue={`${app} import`} /><div className="help">{source === "bitwarden" ? "Folders and collections go inside it." : "Keeper's folders go inside it."} Leave empty to import at the top level.</div></div>
          {source === "bitwarden" ? (
            <div><label htmlFor="filePassword">File password</label><input id="filePassword" name="filePassword" type="password" autoComplete="off" />
              <div className="help">Only for a .json (Encrypted) export made with &quot;Password protected&quot;. Leave empty otherwise.</div></div>
          ) : null}
          <div style={{ alignSelf: "center" }}><label className="check"><input id="skipDuplicates" type="checkbox" name="skipDuplicates" defaultChecked />Skip records already here (same name in the same folder)</label></div>
        </div>
        {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
        {preview ? (
          <div className="import-summary card card-body" style={{ background: "var(--mv-surface-2)" }}>
            <h3 style={{ marginBottom: 8 }}>Ready to import {preview.total} record{preview.total === 1 ? "" : "s"}</h3>
            <dl>
              {Object.entries(preview.byType).map(([t, n]) => <div key={t} style={{ display: "contents" }}><dt>{t}</dt><dd>{n}</dd></div>)}
              <dt>Folders</dt><dd>{preview.folders.length ? `${preview.folders.length}: ${preview.folders.slice(0, 8).join(", ")}${preview.folders.length > 8 ? ", ..." : ""}` : "None"}</dd>
            </dl>
            {preview.extraSecrets ? <p className="muted small" style={{ marginTop: 8 }}>{preview.extraSecrets} record(s) have sensitive fields with no matching field here; each gets an extra encrypted Secret entry next to it.</p> : null}
            {preview.multiFolder ? <p className="muted small">{preview.multiFolder} record(s) are in more than one {source === "bitwarden" ? "collection" : "folder"} in {app}; each is imported once, into the first.</p> : null}
            {preview.warnings.map((w, i) => <p key={i} className="muted small">{w}</p>)}
          </div>
        ) : null}
        {done ? (
          <div className="alert alert-ok" role="status">
            Imported {done.imported} of {done.total}.{done.skipped ? ` Skipped ${done.skipped} already here.` : ""}{done.failed.length ? ` ${done.failed.length} failed.` : ""}{" "}
            <Link href={`/orgs/${orgId}`}>Open the vault</Link>
            {done.failed.length ? <ul className="small" style={{ marginTop: 6 }}>{done.failed.slice(0, 20).map((f, i) => <li key={i}><strong>{f.name}</strong>: {f.reason}</li>)}</ul> : null}
          </div>
        ) : null}
        <div className="form-foot" style={{ marginTop: 0 }}>
          <button type="submit" className="btn btn-primary" disabled={busy}><Upload size={14} />{busy ? "Working..." : preview ? `Import ${preview.total} record${preview.total === 1 ? "" : "s"}` : "Check the file"}</button>
          {preview ? <button type="button" className="btn" onClick={() => setPreview(null)}>Cancel</button> : null}
        </div>
      </form>
    </section>
  );
}
