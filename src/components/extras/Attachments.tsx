"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Download, Eye, Lock, Paperclip, Trash2, Upload, X } from "lucide-react";
import { maybeViewable } from "@/lib/viewer";
import { FileViewer } from "./FileViewer";
import { toast } from "../commands";
import { LocalTime } from "../LocalTime";
import { withBase } from "@/lib/base-path";

type File_ = { id: string; filename: string; size: number; sensitive: boolean; uploadedBy: string | null; createdAt: string };
const size = (n: number) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`);

export function Attachments({ orgId, kind, entityId, files, canUpload, canDelete, canReveal }: {
  orgId: string; kind: string; entityId: string; files: File_[]; canUpload: boolean; canDelete: boolean; canReveal: boolean;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  // Files chosen or dropped wait here until "Upload", each with its own "Contains secrets" tick.
  const [staged, setStaged] = useState<{ file: File; sensitive: boolean }[]>([]);
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const viewables = files.filter((f) => (!f.sensitive || canReveal) && maybeViewable(f.filename));

  function stage(list: FileList | File[]) {
    // Copy now: the input's FileList empties when it is reset straight after this call.
    const added = Array.from(list).map((file) => ({ file, sensitive: true }));
    setStaged((cur) => [...cur, ...added]);
  }

  async function upload() {
    setBusy(true);
    const left: typeof staged = [];
    for (const s of staged) {
      const body = new FormData();
      body.set("orgId", orgId); body.set("kind", kind); body.set("entityId", entityId); body.set("sensitive", String(s.sensitive)); body.set("file", s.file);
      const r = await fetch(withBase("/api/attachments"), { method: "POST", body });
      if (!r.ok) { left.push(s); toast(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `Could not upload ${s.file.name}.`, "error"); }
      else toast(`Uploaded ${s.file.name}`);
    }
    setStaged(left); setBusy(false); router.refresh();
  }

  async function setSecret(f: File_, sensitive: boolean) {
    setChanging(f.id);
    const r = await fetch(withBase(`/api/attachments/${f.id}`), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sensitive }) });
    setChanging(null);
    if (!r.ok) toast(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Could not change the file.", "error");
    else { toast(sensitive ? `${f.filename} marked as containing secrets` : `${f.filename} no longer marked as containing secrets`); router.refresh(); }
  }

  return (
    <section className={`card${drag ? " drop-target" : ""}`}
      onDragOver={(e) => { if (canUpload) { e.preventDefault(); setDrag(true); } }} onDragLeave={() => setDrag(false)}
      onDrop={(e) => { if (!canUpload) return; e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) stage(e.dataTransfer.files); }}>
      <div className="card-head">
        <h2>Files</h2>
        {canUpload ? (
          <div className="row">
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => input.current?.click()}><Upload size={14} />Add files</button>
            <input ref={input} type="file" multiple hidden aria-label="Choose files to upload" onChange={(e) => { if (e.target.files?.length) stage(e.target.files); e.target.value = ""; }} />
          </div>
        ) : null}
      </div>
      {staged.length ? (
        <div className="card-body staged-files" aria-label="Files ready to upload">
          <p className="muted small" style={{ margin: "0 0 6px" }}>Tick &quot;Contains secrets&quot; on any file that holds passwords, keys or other secrets. Only people who can use secrets can open those.</p>
          <table><tbody>{staged.map((s, i) => (
            <tr key={`${s.file.name}-${i}`}>
              <td className="primary"><span className="with-icon"><Paperclip size={14} className="ico ico-doc" />{s.file.name}</span><div className="muted small">{size(s.file.size)}</div></td>
              <td><label className="check small"><input type="checkbox" checked={s.sensitive} disabled={busy} aria-label={`${s.file.name} contains secrets`}
                onChange={(e) => setStaged((cur) => cur.map((x, j) => (j === i ? { ...x, sensitive: e.target.checked } : x)))} />Contains secrets</label></td>
              <td style={{ textAlign: "right" }}><button type="button" className="btn btn-ghost btn-icon" disabled={busy} aria-label={`Remove ${s.file.name}`}
                onClick={() => setStaged((cur) => cur.filter((_, j) => j !== i))}><X size={14} /></button></td>
            </tr>
          ))}</tbody></table>
          <div className="row" style={{ justifyContent: "flex-end", marginTop: 8 }}>
            <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => setStaged([])}>Cancel</button>
            <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => void upload()}><Upload size={14} />{busy ? "Uploading..." : staged.length === 1 ? "Upload" : `Upload ${staged.length} files`}</button>
          </div>
        </div>
      ) : null}
      {files.length ? (
        <table><tbody>{files.map((f) => {
          const allowed = !f.sensitive || canReveal;
          return (
            <tr key={f.id}>
              <td className="primary"><span className="with-icon"><Paperclip size={14} className="ico ico-doc" />{f.filename}</span>
                <div className="muted small">{size(f.size)}{f.uploadedBy ? ` · ${f.uploadedBy}` : ""} · <LocalTime iso={f.createdAt} withTime={false} /></div></td>
              <td>{canUpload ? (
                <label className="check small" title={f.sensitive && !canReveal ? "Only people who can use secrets here can clear this" : "Only people who can use secrets can open files marked like this"}>
                  <input type="checkbox" checked={f.sensitive} disabled={changing === f.id || (f.sensitive && !canReveal)} aria-label={`${f.filename} contains secrets`}
                    onChange={(e) => void setSecret(f, e.target.checked)} />Contains secrets
                </label>
              ) : f.sensitive ? <span className="badge" title="Needs the Use secrets permission to download"><Lock size={11} />Contains secrets</span> : null}</td>
              <td style={{ textAlign: "right" }} className="nowrap">
                {allowed && maybeViewable(f.filename) ? (
                  <button type="button" className="btn btn-sm" onClick={() => setViewing(viewables.findIndex((v) => v.id === f.id))}><Eye size={14} />View</button>
                ) : null}{" "}
                {allowed ? <a className="btn btn-sm" href={withBase(`/api/attachments/${f.id}`)} download><Download size={14} />Download</a>
                  : <span className="muted small">Your role does not include using secrets here</span>}
                {canDelete ? (
                  <button type="button" className="btn btn-ghost btn-icon" aria-label={`Delete ${f.filename}`} onClick={async () => {
                    if (!window.confirm(`Delete ${f.filename}?`)) return;
                    const r = await fetch(withBase(`/api/attachments/${f.id}`), { method: "DELETE" });
                    if (!r.ok) toast("Could not delete the file.", "error"); else { toast(`Deleted ${f.filename}`); router.refresh(); }
                  }}><Trash2 size={14} /></button>
                ) : null}
              </td>
            </tr>
          );
        })}</tbody></table>
      ) : <div className="card-body muted">{canUpload ? "No files yet. Upload, or drop files here: configs, diagrams, PDFs, exports (up to 25 MB each, encrypted at rest)." : "No files."}</div>}
      <FileViewer files={viewables} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)} />
    </section>
  );
}
