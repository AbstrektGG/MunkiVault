"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, ExternalLink, X } from "lucide-react";
import { parseDelimited, type ViewKind } from "@/lib/viewer";
import { Markdown } from "../Markdown";
import { withBase } from "@/lib/base-path";

export type ViewFile = { id: string; filename: string };
type Loaded = { kind: ViewKind; url?: string; text?: string };

// Shows an attachment inside the entry: images, PDFs, Markdown, CSV and plain text.
// The file is fetched as a blob so it is displayed from this page, never as its own document.
export function FileViewer({ files, index, onIndex, onClose }: {
  files: ViewFile[]; index: number | null; onIndex: (i: number) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState("");
  const [raw, setRaw] = useState(false);
  const file = index === null ? null : files[index];

  useEffect(() => {
    if (!file) { dialog.current?.close(); return; }
    if (!dialog.current?.open) dialog.current?.showModal();
    let url: string | undefined;
    let gone = false;
    setLoaded(null); setError(""); setRaw(false);
    (async () => {
      const r = await fetch(withBase(`/api/attachments/${file.id}?view=1`));
      if (!r.ok) { if (!gone) setError((await r.text()) || "Could not open the file."); return; }
      const kind = (r.headers.get("X-View-Kind") ?? "text") as ViewKind;
      if (kind === "image" || kind === "pdf") {
        const blob = await r.blob();
        url = URL.createObjectURL(blob);
        if (!gone) setLoaded({ kind, url }); else URL.revokeObjectURL(url);
      } else {
        const text = await r.text();
        if (!gone) setLoaded({ kind, text });
      }
    })().catch(() => { if (!gone) setError("Could not open the file."); });
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [file]);

  const step = useCallback((d: number) => {
    if (index === null || files.length < 2) return;
    onIndex((index + d + files.length) % files.length);
  }, [index, files.length, onIndex]);

  useEffect(() => {
    if (!file) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.("input, textarea, select")) return;
      if (e.key === "ArrowLeft") step(-1);
      if (e.key === "ArrowRight") step(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [file, step]);

  const textual = loaded && loaded.text !== undefined;

  return (
    <dialog ref={dialog} className="modal viewer" aria-label={file ? `View ${file.filename}` : "File viewer"} onClose={onClose}
      onClick={(e) => { if (e.target === dialog.current) dialog.current?.close(); }}>
      {file ? (
        <div className="viewer-body">
          <div className="viewer-head">
            <div className="viewer-title" title={file.filename}>{file.filename}
              {files.length > 1 ? <span className="muted small"> {(index ?? 0) + 1} of {files.length}</span> : null}</div>
            <div className="row">
              {files.length > 1 ? <>
                <button type="button" className="btn btn-ghost btn-icon" aria-label="Previous file" onClick={() => step(-1)}><ChevronLeft size={16} /></button>
                <button type="button" className="btn btn-ghost btn-icon" aria-label="Next file" onClick={() => step(1)}><ChevronRight size={16} /></button>
              </> : null}
              {textual && (loaded.kind === "markdown" || loaded.kind === "csv") ? (
                <button type="button" className="btn btn-sm" onClick={() => setRaw((v) => !v)}>{raw ? "Formatted" : "Raw"}</button>
              ) : null}
              {loaded?.url ? <a className="btn btn-sm" href={loaded.url} target="_blank" rel="noopener"><ExternalLink size={14} />New tab</a> : null}
              <a className="btn btn-sm" href={withBase(`/api/attachments/${file.id}`)} download><Download size={14} />Download</a>
              <button type="button" className="btn btn-ghost btn-icon" aria-label="Close" onClick={() => dialog.current?.close()}><X size={16} /></button>
            </div>
          </div>
          <div className="viewer-content">
            {error ? <div className="viewer-msg">{error}</div>
              : !loaded ? <div className="viewer-msg muted">Loading...</div>
              : loaded.kind === "image" ? <div className="viewer-image"><img src={loaded.url} alt={file.filename} /></div>
              : loaded.kind === "pdf" ? <iframe className="viewer-pdf" src={loaded.url} title={file.filename} />
              : loaded.kind === "markdown" && !raw ? <div className="viewer-doc"><Markdown source={loaded.text ?? ""} /></div>
              : loaded.kind === "csv" && !raw ? <CsvTable text={loaded.text ?? ""} tab={file.filename.toLowerCase().endsWith(".tsv")} />
              : <pre className="viewer-text">{loaded.text}</pre>}
          </div>
        </div>
      ) : null}
    </dialog>
  );
}

function CsvTable({ text, tab }: { text: string; tab: boolean }) {
  const rows = parseDelimited(text, tab ? "\t" : ",", 1001);
  if (!rows.length) return <div className="viewer-msg muted">The file is empty.</div>;
  const [head, ...body] = rows;
  const shown = body.slice(0, 1000);
  return (
    <div className="viewer-table">
      <table>
        <thead><tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
        <tbody>{shown.map((r, i) => <tr key={i}>{head.map((_, j) => <td key={j}>{r[j] ?? ""}</td>)}</tr>)}</tbody>
      </table>
      {rows.length > 1000 ? <p className="muted small" style={{ padding: 8 }}>Showing the first 1000 rows. Download the file for the rest.</p> : null}
    </div>
  );
}
