"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Download, Eye, Lock, Paperclip, Trash2, Upload } from "lucide-react";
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
  const [sensitive, setSensitive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const viewables = files.filter((f) => (!f.sensitive || canReveal) && maybeViewable(f.filename));

  async function upload(list: FileList | File[]) {
    setBusy(true);
    for (const f of Array.from(list)) {
      const body = new FormData();
      body.set("orgId", orgId); body.set("kind", kind); body.set("entityId", entityId); body.set("sensitive", String(sensitive)); body.set("file", f);
      const r = await fetch(withBase("/api/attachments"), { method: "POST", body });
      if (!r.ok) toast(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `Could not upload ${f.name}.`, "error");
      else toast(`Uploaded ${f.name}`);
    }
    setBusy(false); router.refresh();
  }

  return (
    <section className={`card${drag ? " drop-target" : ""}`}
      onDragOver={(e) => { if (canUpload) { e.preventDefault(); setDrag(true); } }} onDragLeave={() => setDrag(false)}
      onDrop={(e) => { if (!canUpload) return; e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) void upload(e.dataTransfer.files); }}>
      <div className="card-head">
        <h2>Files</h2>
        {canUpload ? (
          <div className="row">
            <label className="check small" title="Only people who can use secrets can download files marked like this">
              <input type="checkbox" checked={sensitive} onChange={(e) => setSensitive(e.target.checked)} />Contains secrets
            </label>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => input.current?.click()}><Upload size={14} />{busy ? "Uploading..." : "Upload"}</button>
            <input ref={input} type="file" multiple hidden aria-label="Choose files to upload" onChange={(e) => { if (e.target.files?.length) void upload(e.target.files); e.target.value = ""; }} />
          </div>
        ) : null}
      </div>
      {files.length ? (
        <table><tbody>{files.map((f) => {
          const allowed = !f.sensitive || canReveal;
          return (
            <tr key={f.id}>
              <td className="primary"><span className="with-icon"><Paperclip size={14} className="ico ico-doc" />{f.filename}</span>
                <div className="muted small">{size(f.size)}{f.uploadedBy ? ` · ${f.uploadedBy}` : ""} · <LocalTime iso={f.createdAt} withTime={false} /></div></td>
              <td>{f.sensitive ? <span className="badge" title="Needs the Use secrets permission to download"><Lock size={11} />Contains secrets</span> : null}</td>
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
