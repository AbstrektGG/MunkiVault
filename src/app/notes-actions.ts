"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit, requireOrg } from "@/lib/access";
import { isKind } from "@/lib/entities";
import { getEntry } from "@/lib/store";
import { createNote, deleteNote, getNote, moveNote, noteHistory, updateNote } from "@/lib/notes";
import type { FormState } from "./actions";

const entryPath = (orgId: string, kind: string, id: string) => `/orgs/${orgId}/${kind}/${id}`;

async function entryFor(orgId: string, kind: string, entityId: string) {
  if (!isKind(kind)) throw new Error("Unknown entry type.");
  const e = await getEntry(kind, orgId, entityId);
  if (!e) throw new Error("This entry no longer exists.");
  return e;
}

export async function saveNoteAction(orgId: string, kind: string, entityId: string, noteId: string | null, _prev: FormState, form: FormData): Promise<FormState> {
  let target: string;
  try {
    const { user } = await requireOrg(orgId, "edit");
    const entry = await entryFor(orgId, kind, entityId);
    const title = String(form.get("title") ?? ""), content = String(form.get("content") ?? "");
    if (noteId) {
      const note = await getNote(orgId, noteId);
      if (!note || note.entityId !== entityId) return { error: "This note no longer exists." };
      if (await updateNote(note, title, content, user.id, Number(form.get("version")))) {
        await audit(user, "notes.updated", { orgId, entityType: kind, entityId, detail: `${entry.name}: ${title.trim()}` });
      }
      target = note.id;
    } else {
      const note = await createNote(orgId, kind, entityId, title, content, user.id);
      await audit(user, "notes.created", { orgId, entityType: kind, entityId, detail: `${entry.name}: ${note.title}` });
      target = note.id;
    }
  } catch (err) {
    const digest = (err as { digest?: unknown })?.digest;
    if (typeof digest === "string" && digest.startsWith("NEXT_")) throw err;
    return { error: err instanceof Error ? err.message : "Could not save the note." };
  }
  redirect(`${entryPath(orgId, kind, entityId)}?note=${target}#notes`);
}

export async function deleteNoteAction(orgId: string, noteId: string) {
  const { user } = await requireOrg(orgId, "delete");
  const note = await getNote(orgId, noteId);
  if (!note) return;
  await deleteNote(note, user.id);
  await audit(user, "notes.deleted", { orgId, entityType: note.kind, entityId: note.entityId, detail: note.title });
  redirect(`${entryPath(orgId, note.kind, note.entityId)}#notes`);
}

export async function moveNoteAction(orgId: string, noteId: string, dir: -1 | 1) {
  await requireOrg(orgId, "edit");
  const note = await getNote(orgId, noteId);
  if (!note) return;
  await moveNote(note, dir === -1 ? -1 : 1);
  revalidatePath(entryPath(orgId, note.kind, note.entityId));
}

export async function restoreNoteAction(orgId: string, noteId: string, version: number) {
  const { user } = await requireOrg(orgId, "edit");
  const note = await getNote(orgId, noteId);
  if (!note) return;
  const rev = (await noteHistory(orgId, noteId)).find((r) => r.version === version);
  if (!rev) return;
  const snap = rev.snapshot as { title?: string; content?: string };
  if (await updateNote(note, String(snap.title ?? note.title), String(snap.content ?? ""), user.id, undefined, "restore")) {
    await audit(user, "notes.restored", { orgId, entityType: note.kind, entityId: note.entityId, detail: `${note.title}: version ${version}` });
  }
  redirect(`${entryPath(orgId, note.kind, note.entityId)}?note=${note.id}#notes`);
}
