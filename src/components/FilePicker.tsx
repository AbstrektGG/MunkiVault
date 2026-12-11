"use client";

import { useRef, useState } from "react";
import { FileUp, X } from "lucide-react";

// A themed replacement for the browser's "Choose file" control. The real input stays in the
// form (visually hidden), so FormData and validation work as before. Files can also be dropped.
export function FilePicker({ id, name, accept, hint }: { id: string; name: string; accept?: string; hint?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);

  function take(list: FileList | null) {
    setFile(list?.[0] ?? null);
  }

  return (
    <div className={`file-picker${drag ? " drag" : ""}${file ? " chosen" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault(); setDrag(false);
        if (!input.current || !e.dataTransfer.files.length) return;
        const dt = new DataTransfer(); dt.items.add(e.dataTransfer.files[0]);
        input.current.files = dt.files; take(dt.files);
        input.current.dispatchEvent(new Event("change", { bubbles: true }));
      }}>
      <input ref={input} id={id} name={name} type="file" accept={accept} className="sr-only" onChange={(e) => take(e.target.files)} />
      <FileUp size={18} className="file-picker-ico" aria-hidden />
      <div className="file-picker-text">
        {file ? <><strong>{file.name}</strong><span className="muted small">{(file.size / 1024).toFixed(1)} KB</span></>
          : <><strong>Choose a file</strong><span className="muted small">{hint ?? "or drop it here"}</span></>}
      </div>
      <button type="button" className="btn btn-sm" onClick={() => input.current?.click()}>{file ? "Change" : "Browse"}</button>
      {file ? (
        <button type="button" className="btn btn-ghost btn-icon" aria-label="Clear the chosen file" onClick={() => {
          if (!input.current) return;
          input.current.value = ""; setFile(null);
          input.current.dispatchEvent(new Event("change", { bubbles: true }));
        }}><X size={14} /></button>
      ) : null}
    </div>
  );
}
