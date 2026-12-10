import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOrg } from "@/lib/access";
import { isKind } from "@/lib/entities";
import { getEntry } from "@/lib/store";
import { NoteForm } from "@/components/notes/NoteForm";

export const metadata = { title: "New note" };

export default async function NewNote({ params }: { params: Promise<{ orgId: string; kind: string; id: string }> }) {
  const { orgId, kind, id } = await params;
  if (!isKind(kind)) notFound();
  await requireOrg(orgId, "edit");
  const entry = await getEntry(kind, orgId, id);
  if (!entry) notFound();
  return (
    <div className="stack">
      <div><div className="crumbs"><Link href={`/orgs/${orgId}/${kind}/${id}#notes`}>{entry.name}</Link> / Notes</div><h2 style={{ fontSize: 19 }}>New note</h2></div>
      <NoteForm orgId={orgId} kind={kind} entityId={id} />
    </div>
  );
}
