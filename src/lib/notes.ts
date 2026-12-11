import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { entryNotes, revisions, users } from "@/db/schema";
import { isUuid } from "./access";

// Markdown pages inside an entry. Every save is kept as a version in `revisions` (entity type "notes").
export type Note = typeof entryNotes.$inferSelect;
export const MAX_NOTE = 500_000;
export const MAX_NOTES_PER_ENTRY = 50;

export const notesOf = (kind: string, entityId: string) =>
  db.select().from(entryNotes).where(and(eq(entryNotes.kind, kind), eq(entryNotes.entityId, entityId))).orderBy(asc(entryNotes.position), asc(entryNotes.createdAt));

export async function getNote(orgId: string, noteId: string): Promise<Note | null> {
  if (!isUuid(noteId)) return null;
  const [n] = await db.select().from(entryNotes).where(and(eq(entryNotes.id, noteId), eq(entryNotes.orgId, orgId))).limit(1);
  return n ?? null;
}

const snapshot = (n: { title: string; content: string }) => ({ title: n.title, content: n.content });

export function cleanNote(title: string, content: string) {
  const t = title.trim().replace(/\s+/g, " ");
  if (!t || t.length > 120) throw new Error("Give the note a title (up to 120 characters).");
  const c = content.replace(/\r\n?/g, "\n");
  if (c.length > MAX_NOTE) throw new Error("The note is too long.");
  return { title: t, content: c.trim() ? c : "" };
}

export async function createNote(orgId: string, kind: string, entityId: string, title: string, content: string, userId: string) {
  const v = cleanNote(title, content);
  return db.transaction(async (tx) => {
    const [{ n, max }] = await tx.select({ n: sql<number>`count(*)::int`, max: sql<number>`coalesce(max(${entryNotes.position}), -1)::int` })
      .from(entryNotes).where(and(eq(entryNotes.kind, kind), eq(entryNotes.entityId, entityId)));
    if (n >= MAX_NOTES_PER_ENTRY) throw new Error(`An entry can have up to ${MAX_NOTES_PER_ENTRY} notes.`);
    const [row] = await tx.insert(entryNotes).values({ orgId, kind, entityId, ...v, position: max + 1, updatedBy: userId }).returning();
    await tx.insert(revisions).values({ orgId, entityType: "notes", entityId: row.id, version: 1, action: "create", snapshot: snapshot(v), userId });
    return row;
  });
}

// Returns false when nothing changed. Throws when someone else saved first.
export async function updateNote(note: Note, title: string, content: string, userId: string, expectVersion?: number, action: "update" | "restore" = "update") {
  const v = cleanNote(title, content);
  if (expectVersion !== undefined && expectVersion !== note.version) throw new Error("Someone else saved this note while you were editing. Reload to see their changes.");
  if (v.title === note.title && v.content === note.content) return false;
  const version = note.version + 1;
  await db.transaction(async (tx) => {
    await tx.update(entryNotes).set({ ...v, version, updatedAt: new Date(), updatedBy: userId }).where(eq(entryNotes.id, note.id));
    await tx.insert(revisions).values({ orgId: note.orgId, entityType: "notes", entityId: note.id, version, action, snapshot: snapshot(v), userId });
  });
  return true;
}

export async function deleteNote(note: Note, userId: string) {
  await db.transaction(async (tx) => {
    await tx.insert(revisions).values({ orgId: note.orgId, entityType: "notes", entityId: note.id, version: note.version + 1, action: "delete", snapshot: snapshot(note), userId });
    await tx.delete(entryNotes).where(eq(entryNotes.id, note.id));
  });
}

// Moves a note one place left or right among its entry's notes.
export async function moveNote(note: Note, dir: -1 | 1) {
  const list = await notesOf(note.kind, note.entityId);
  const i = list.findIndex((n) => n.id === note.id), j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  await db.transaction(async (tx) => {
    for (const [pos, n] of list.entries()) if (n.position !== pos) await tx.update(entryNotes).set({ position: pos }).where(eq(entryNotes.id, n.id));
  });
}

export const noteHistory = (orgId: string, noteId: string) =>
  db.select({ id: revisions.id, version: revisions.version, action: revisions.action, snapshot: revisions.snapshot, createdAt: revisions.createdAt, userName: users.name })
    .from(revisions).leftJoin(users, eq(users.id, revisions.userId))
    .where(and(eq(revisions.entityType, "notes"), eq(revisions.entityId, noteId), eq(revisions.orgId, orgId))).orderBy(desc(revisions.version));

