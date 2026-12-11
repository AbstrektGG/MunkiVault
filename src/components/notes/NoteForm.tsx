"use client";

import Link from "next/link";
import { useState } from "react";
import { saveNoteAction } from "@/app/notes-actions";
import { ActionForm, Submit } from "../ui";
import { MarkdownEditor } from "../MarkdownEditor";

const TEMPLATES: [string, string][] = [
  ["IP table", "| Address | Hostname | Device | Notes |\n| --- | --- | --- | --- |\n| 10.0.0.1 | gw01 | Firewall | Default gateway |\n| | | | |\n"],
  ["DHCP ranges", "| Scope | Range | Gateway | DNS | Lease |\n| --- | --- | --- | --- | --- |\n| Staff | 10.0.10.100 - 10.0.10.250 | 10.0.10.1 | 10.0.0.10 | 8 days |\n"],
  ["Installed applications", "| Application | Version | Licence | Notes |\n| --- | --- | --- | --- |\n| | | | |\n"],
  ["Ports and services", "| Port | Protocol | Service | Exposed to |\n| --- | --- | --- | --- |\n| 443 | TCP | HTTPS | Internet |\n"],
];

export function NoteForm({ orgId, kind, entityId, note }: { orgId: string; kind: string; entityId: string; note?: { id: string; title: string; content: string; version: number } }) {
  const back = `/orgs/${orgId}/${kind}/${entityId}${note ? `?note=${note.id}` : ""}#notes`;
  return (
    <ActionForm action={saveNoteAction.bind(null, orgId, kind, entityId, note?.id ?? null)} className="card card-body">
      {note ? <input type="hidden" name="version" value={note.version} /> : null}
      <div style={{ maxWidth: 520, marginBottom: 14 }}>
        <label htmlFor="title">Title *</label>
        <input id="title" name="title" type="text" required maxLength={120} defaultValue={note?.title} placeholder="IP table" list="note-titles" autoFocus={!note} />
        <datalist id="note-titles">{TEMPLATES.map(([t]) => <option key={t} value={t} />)}</datalist>
      </div>
      <label htmlFor="content">Content</label>
      {note ? <MarkdownEditor name="content" defaultValue={note.content} rows={22} orgId={orgId} /> : <NewNoteEditor orgId={orgId} />}
      <div className="form-foot">
        <Submit>{note ? "Save note" : "Create note"}</Submit>
        <Link href={back} className="btn">Cancel</Link>
      </div>
    </ActionForm>
  );
}

// For a new note: start blank or from a table template. Choosing one reloads the editor with it.
function NewNoteEditor({ orgId }: { orgId: string }) {
  const [seed, setSeed] = useState({ n: 0, body: "" });
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row small muted">Start from a template:
        {TEMPLATES.map(([t, body]) => (
          <button key={t} type="button" className="btn btn-sm btn-ghost" onClick={(e) => {
            const form = e.currentTarget.form!;
            const title = form.elements.namedItem("title") as HTMLInputElement;
            const current = form.querySelector<HTMLInputElement | HTMLTextAreaElement>("[name=content]")?.value ?? "";
            if (current.trim() && !window.confirm("Replace what you have written with the template?")) return;
            if (!title.value.trim()) title.value = t;
            setSeed((s) => ({ n: s.n + 1, body }));
          }}>{t}</button>
        ))}
      </div>
      <MarkdownEditor key={seed.n} name="content" defaultValue={seed.body} rows={22} orgId={orgId} />
    </div>
  );
}
