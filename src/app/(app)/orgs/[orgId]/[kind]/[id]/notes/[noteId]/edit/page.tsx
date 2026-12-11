import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOrg } from "@/lib/access";
import { isKind } from "@/lib/entities";
import { getEntry } from "@/lib/store";
import { getNote } from "@/lib/notes";
import { NoteForm } from "@/components/notes/NoteForm";

export const metadata = { title: "Edit note" };

export default async function EditNote({ params }: { params: Promise<{ orgId: string; kind: string; id: string; noteId: string }> }) {
  const { orgId, kind, id, noteId } = await params;
  if (!isKind(kind)) notFound();
  await requireOrg(orgId, "edit");
  const [entry, note] = await Promise.all([getEntry(kind, orgId, id), getNote(orgId, noteId)]);
  if (!entry || !note || note.entityId !== id) notFound();
  return (
    <div className="stack">
      <div><div className="crumbs"><Link href={`/orgs/${orgId}/${kind}/${id}?note=${note.id}#notes`}>{entry.name}</Link> / Notes</div><h2 style={{ fontSize: 19 }}>Edit {note.title}</h2></div>
      <NoteForm orgId={orgId} kind={kind} entityId={id} note={{ id: note.id, title: note.title, content: note.content, version: note.version }} />
    </div>
  );
}
