import Link from "next/link";
import { notFound } from "next/navigation";
import { RotateCcw } from "lucide-react";
import { restoreNoteAction } from "@/app/notes-actions";
import { has, requireOrg } from "@/lib/access";
import { isKind } from "@/lib/entities";
import { diffLines, fold } from "@/lib/diff";
import { fmtDateTime } from "@/lib/format";
import { getEntry } from "@/lib/store";
import { getNote, noteHistory } from "@/lib/notes";
import { ConfirmButton } from "@/components/ui";

export const metadata = { title: "Note history" };

export default async function NoteHistory({ params }: { params: Promise<{ orgId: string; kind: string; id: string; noteId: string }> }) {
  const { orgId, kind, id, noteId } = await params;
  if (!isKind(kind)) notFound();
  const { perms } = await requireOrg(orgId);
  const [entry, note] = await Promise.all([getEntry(kind, orgId, id), getNote(orgId, noteId)]);
  if (!entry || !note || note.entityId !== id) notFound();
  const revs = await noteHistory(orgId, noteId);
  const snap = (s: unknown) => s as { title?: string; content?: string };
  return (
    <div className="stack">
      <div><div className="crumbs"><Link href={`/orgs/${orgId}/${kind}/${id}?note=${note.id}#notes`}>{entry.name}</Link> / Notes / {note.title}</div><h2 style={{ fontSize: 19 }}>History</h2></div>
      <section className="card">
        {revs.map((rev, i) => {
          const now = snap(rev.snapshot), before = revs[i + 1] ? snap(revs[i + 1].snapshot) : { title: "", content: "" };
          const lines = fold(diffLines(before.content ?? "", now.content ?? ""));
          return (
            <div className="rev" key={rev.id}>
              <div className="rev-head">
                <div className="row">
                  <strong>Version {rev.version}</strong>
                  <span className="badge">{rev.action === "create" ? "Created" : rev.action === "restore" ? "Restored" : "Edited"}</span>
                  {rev.version === note.version ? <span className="badge badge-accent">Current</span> : null}
                  <span className="muted small">{fmtDateTime(rev.createdAt)} by {rev.userName ?? "a removed user"}</span>
                </div>
                {has(perms, "edit") && rev.version !== note.version ? (
                  <ConfirmButton className="btn btn-sm" action={restoreNoteAction.bind(null, orgId, note.id, rev.version)} question={`Restore version ${rev.version}? This saves it as a new version.`}>
                    <RotateCcw size={14} />Restore
                  </ConfirmButton>
                ) : null}
              </div>
              {before.title && before.title !== now.title ? <div className="change"><span className="name">Title</span>: <del>{before.title}</del> to <ins>{now.title}</ins></div> : null}
              {lines.length ? (
                <div className="change"><span className="name">Content</span>
                  <div className="diff">{lines.map((l, j) => <div key={j} className={l.op}>{l.op === "add" ? "+ " : l.op === "del" ? "- " : l.op === "gap" ? "" : "  "}{l.text}</div>)}</div>
                </div>
              ) : <div className="change muted">No content changes.</div>}
            </div>
          );
        })}
      </section>
    </div>
  );
}
