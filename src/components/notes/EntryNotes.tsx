"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Download, FileText, History, Maximize2, Pencil, Plus, Trash2 } from "lucide-react";
import { deleteNoteAction, moveNoteAction } from "@/app/notes-actions";
import { Markdown } from "../Markdown";
import { ConfirmButton, CopyButton } from "../ui";
import { LocalTime } from "../LocalTime";

export type NoteView = { id: string; title: string; content: string; version: number; updatedAt: string; updatedBy: string | null };

// The Markdown notes kept inside an entry, as tabs. The chosen tab follows ?note= so links and reloads land on it.
export function EntryNotes({ orgId, kind, entityId, notes, initial, canEdit, canDelete }: {
  orgId: string; kind: string; entityId: string; notes: NoteView[]; initial?: string; canEdit: boolean; canDelete: boolean;
}) {
  const base = `/orgs/${orgId}/${kind}/${entityId}`;
  const [active, setActive] = useState(notes.some((n) => n.id === initial) ? initial! : notes[0]?.id);
  useEffect(() => { if (!notes.some((n) => n.id === active)) setActive(notes[0]?.id); }, [notes, active]);
  // Arriving from a save, a search hit or a link to one note: bring the notes into view.
  useEffect(() => {
    if (initial && notes.some((n) => n.id === initial)) document.getElementById("notes")?.scrollIntoView({ block: "start" });
  }, [initial]); // eslint-disable-line react-hooks/exhaustive-deps
  const note = notes.find((n) => n.id === active);
  const i = notes.findIndex((n) => n.id === active);

  function choose(id: string) {
    setActive(id);
    const url = new URL(window.location.href); url.searchParams.set("note", id); url.hash = "notes";
    window.history.replaceState(null, "", url);
  }
  function download(n: NoteView) {
    const blob = new Blob([n.content], { type: "text/markdown;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `${n.title.replace(/[\\/:*?"<>|]+/g, "_")}.md`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <section className="card" id="notes">
      <div className="card-head">
        <h2>Notes</h2>
        {canEdit ? <Link href={`${base}/notes/new`} className="btn btn-sm"><Plus size={14} />New note</Link> : null}
      </div>
      {notes.length ? (
        <>
          <div className="note-tabs" role="tablist" aria-label="Notes">
            {notes.map((n) => (
              <button key={n.id} type="button" role="tab" aria-selected={n.id === active} onClick={() => choose(n.id)} title={n.title}>
                <FileText size={13} aria-hidden />{n.title}
              </button>
            ))}
          </div>
          {note ? (
            <div role="tabpanel" aria-label={note.title} className="note-panel">
              <div className="note-bar">
                <span className="muted small">Version {note.version}. Updated <LocalTime iso={note.updatedAt} />{note.updatedBy ? ` by ${note.updatedBy}` : ""}.</span>
                <div className="row" style={{ gap: 6 }}>
                  {canEdit && notes.length > 1 ? (
                    <>
                      <form action={moveNoteAction.bind(null, orgId, note.id, -1)}><button className="btn btn-ghost btn-icon" disabled={i === 0} aria-label="Move left" title="Move left"><ChevronLeft size={15} /></button></form>
                      <form action={moveNoteAction.bind(null, orgId, note.id, 1)}><button className="btn btn-ghost btn-icon" disabled={i === notes.length - 1} aria-label="Move right" title="Move right"><ChevronRight size={15} /></button></form>
                    </>
                  ) : null}
                  <CopyButton value={note.content} label="Copy" />
                  <button type="button" className="btn btn-sm" onClick={() => download(note)}><Download size={14} />.md</button>
                  <Link href={`${base}/notes/${note.id}`} className="btn btn-sm" title="Open full width"><Maximize2 size={14} />Open</Link>
                  <Link href={`${base}/notes/${note.id}/history`} className="btn btn-sm"><History size={14} />History</Link>
                  {canEdit ? <Link href={`${base}/notes/${note.id}/edit`} className="btn btn-sm"><Pencil size={14} />Edit</Link> : null}
                  {canDelete ? (
                    <ConfirmButton action={deleteNoteAction.bind(null, orgId, note.id)} question={`Delete the note "${note.title}"? Its history is kept.`} className="btn btn-sm btn-danger">
                      <Trash2 size={14} />Delete
                    </ConfirmButton>
                  ) : null}
                </div>
              </div>
              <div className="card-body">{note.content ? <Markdown source={note.content} /> : <p className="muted">This note is empty.</p>}</div>
            </div>
          ) : null}
        </>
      ) : (
        <div className="card-body muted">
          {canEdit ? <>No notes yet. Add Markdown pages here for things like an IP table, DHCP ranges or installed applications. <Link href={`${base}/notes/new`}>New note</Link></> : "No notes."}
        </div>
      )}
    </section>
  );
}
