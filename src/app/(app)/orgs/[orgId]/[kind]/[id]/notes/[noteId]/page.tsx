import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { History, Pencil } from "lucide-react";
import { db } from "@/db";
import { users } from "@/db/schema";
import { has, requireOrg } from "@/lib/access";
import { isKind } from "@/lib/entities";
import { fmtDateTime } from "@/lib/format";
import { getEntry } from "@/lib/store";
import { getNote } from "@/lib/notes";
import { Markdown } from "@/components/Markdown";
import { CopyButton } from "@/components/ui";

export const metadata = { title: "Note" };

// One note, full width, for long tables.
export default async function NotePage({ params }: { params: Promise<{ orgId: string; kind: string; id: string; noteId: string }> }) {
  const { orgId, kind, id, noteId } = await params;
  if (!isKind(kind)) notFound();
  const { perms } = await requireOrg(orgId);
  const [entry, note] = await Promise.all([getEntry(kind, orgId, id), getNote(orgId, noteId)]);
  if (!entry || !note || note.entityId !== id) notFound();
  const [by] = note.updatedBy ? await db.select({ name: users.name }).from(users).where(eq(users.id, note.updatedBy)).limit(1) : [];
  const base = `/orgs/${orgId}/${kind}/${id}`;
  return (
    <div className="stack">
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div><div className="crumbs"><Link href={`${base}?note=${note.id}#notes`}>{entry.name}</Link> / Notes</div><h2 style={{ fontSize: 19 }}>{note.title}</h2></div>
        <div className="actions">
          <CopyButton value={note.content} label="Copy Markdown" />
          <Link href={`${base}/notes/${note.id}/history`} className="btn"><History size={14} />History</Link>
          {has(perms, "edit") ? <Link href={`${base}/notes/${note.id}/edit`} className="btn"><Pencil size={14} />Edit</Link> : null}
        </div>
      </div>
      <section className="card card-body">{note.content ? <Markdown source={note.content} /> : <p className="muted">This note is empty.</p>}</section>
      <p className="muted small">Version {note.version}. Last updated {fmtDateTime(note.updatedAt)}{by ? ` by ${by.name}` : ""}.</p>
    </div>
  );
}
