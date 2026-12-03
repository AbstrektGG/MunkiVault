"use client";

import { Download } from "lucide-react";

// Saves text as a file, made in the browser: nothing extra is fetched.
export function DownloadButton({ text, fileName, label = "Download" }: { text: string; fileName: string; label?: string }) {
  const title = `Download ${fileName}`;
  return (
    <button type="button" className={`btn btn-sm${label ? "" : " btn-icon"}`} title={title} aria-label={label ? undefined : title} onClick={() => {
      const url = URL.createObjectURL(new Blob([text.endsWith("\n") ? text : `${text}\n`], { type: "text/plain;charset=utf-8" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: fileName });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }}>
      <Download size={14} />{label || null}
    </button>
  );
}
