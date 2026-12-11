import "server-only";
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { assets, attachments, breachChecks, entryNotes, integrationLinks, certificates, credentials, documents, entryTags, favourites, items, organizations, otps, recentItems, relations } from "@/db/schema";
import type { Kind } from "./entities";
import { isKind } from "./entities";
import { applyIcons, forgetEntryIcon } from "./entry-icons";

const TABLES = { assets, credentials, certificates, documents, otp: otps, items } as const;
export type Ref = { kind: string; entityId: string };
export type Labelled = Ref & { orgId: string; orgName: string; name: string; icon: string };

// Names and icons for a list of entry references, skipping any that no longer exist.
export async function labelRefs(refs: Ref[]): Promise<Labelled[]> {
  const out = new Map<string, Labelled>();
  const byKind = new Map<Kind, string[]>();
  for (const r of refs) if (isKind(r.kind)) byKind.set(r.kind, [...(byKind.get(r.kind) ?? []), r.entityId]);
  await Promise.all([...byKind].map(async ([kind, ids]) => {
    const t = TABLES[kind] as typeof assets;
    const fields: Record<string, PgColumn> = { id: t.id, name: t.name, orgId: t.orgId, orgName: organizations.name };
    if (kind === "assets") fields.icon = assets.type;
    if (kind === "items") fields.icon = items.type;
    const rows = await db.select(fields).from(t).innerJoin(organizations, eq(organizations.id, t.orgId)).where(inArray(t.id, ids));
    for (const r of rows as unknown as { id: string; name: string; orgId: string; orgName: string; icon?: string }[]) {
      const icon = kind === "assets" ? r.icon ?? "server" : kind === "items" ? `item:${r.icon}` : kind === "credentials" ? "credential" : kind === "certificates" ? "certificate" : kind === "otp" ? "otp" : "document";
      out.set(`${kind}:${r.id}`, { kind, entityId: r.id, orgId: r.orgId, orgName: r.orgName, name: r.name, icon });
    }
  }));
  return applyIcons(refs.map((r) => out.get(`${r.kind}:${r.entityId}`)).filter((x): x is Labelled => Boolean(x)));
}

// ---------- Tags ----------

export const normaliseTag = (t: string) => t.trim().toLowerCase().replace(/^#/, "").replace(/\s+/g, "-").replace(/[^a-z0-9._-]/g, "").slice(0, 40);

export async function tagsOf(kind: string, entityId: string): Promise<string[]> {
  return (await db.select({ tag: entryTags.tag }).from(entryTags).where(and(eq(entryTags.kind, kind), eq(entryTags.entityId, entityId))).orderBy(entryTags.tag)).map((r) => r.tag);
}

export async function setTags(orgId: string, kind: string, entityId: string, tags: string[]) {
  const clean = [...new Set(tags.map(normaliseTag).filter(Boolean))].slice(0, 30);
  await db.transaction(async (tx) => {
    await tx.delete(entryTags).where(and(eq(entryTags.kind, kind), eq(entryTags.entityId, entityId)));
    if (clean.length) await tx.insert(entryTags).values(clean.map((tag) => ({ orgId, kind, entityId, tag })));
  });
  return clean;
}

export async function tagSuggestions(orgIds: string[]): Promise<string[]> {
  if (!orgIds.length) return [];
  return (await db.selectDistinct({ tag: entryTags.tag }).from(entryTags).where(inArray(entryTags.orgId, orgIds)).orderBy(entryTags.tag).limit(500)).map((r) => r.tag);
}

// ---------- Favourites and recently used ----------

export async function isFavourite(userId: string, kind: string, entityId: string) {
  return (await db.$count(favourites, and(eq(favourites.userId, userId), eq(favourites.kind, kind), eq(favourites.entityId, entityId)))) > 0;
}

export async function recordView(userId: string, orgId: string, kind: string, entityId: string) {
  await db.insert(recentItems).values({ userId, orgId, kind, entityId })
    .onConflictDoUpdate({ target: [recentItems.userId, recentItems.kind, recentItems.entityId], set: { viewedAt: sql`now()` } });
  // Keep the list short: drop anything beyond the 50 most recent.
  await db.execute(sql`delete from ${recentItems} where ${recentItems.userId} = ${userId} and (${recentItems.kind}, ${recentItems.entityId}) not in
    (select kind, entity_id from ${recentItems} where user_id = ${userId} order by viewed_at desc limit 50)`);
}

export async function favouritesFor(userId: string, orgIds: string[], limit = 500) {
  if (!orgIds.length) return [];
  const rows = await db.select().from(favourites).where(and(eq(favourites.userId, userId), inArray(favourites.orgId, orgIds))).orderBy(desc(favourites.createdAt)).limit(limit);
  return labelRefs(rows);
}

export async function recentFor(userId: string, orgIds: string[], limit = 10) {
  if (!orgIds.length) return [];
  const rows = await db.select().from(recentItems).where(and(eq(recentItems.userId, userId), inArray(recentItems.orgId, orgIds))).orderBy(desc(recentItems.viewedAt)).limit(limit);
  return labelRefs(rows);
}

// ---------- Related items ----------

export async function relatedTo(kind: string, entityId: string) {
  const rows = await db.select().from(relations).where(or(and(eq(relations.aKind, kind), eq(relations.aId, entityId)), and(eq(relations.bKind, kind), eq(relations.bId, entityId))));
  const others = rows.map((r) => (r.aId === entityId && r.aKind === kind ? { id: r.id, kind: r.bKind, entityId: r.bId, note: r.note } : { id: r.id, kind: r.aKind, entityId: r.aId, note: r.note }));
  const labelled = await labelRefs(others);
  return labelled.map((l) => ({ ...l, relationId: others.find((o) => o.kind === l.kind && o.entityId === l.entityId)!.id, note: others.find((o) => o.kind === l.kind && o.entityId === l.entityId)!.note }));
}

// ---------- Attachments (encrypted on disk) ----------

export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const dataDir = () => process.env.MUNKIVAULT_DATA_DIR || path.join(process.cwd(), "data");
const fileFor = (id: string) => path.join(dataDir(), "attachments", id);

function fileKey(): Buffer {
  const master = Buffer.from(process.env.MUNKIVAULT_MASTER_KEY ?? "", "base64");
  if (master.length !== 32) throw new Error("MUNKIVAULT_MASTER_KEY is not set");
  return Buffer.from(hkdfSync("sha256", master, Buffer.alloc(0), "munkivault attachments v1", 32));
}

// File layout: "MVA1" | 12-byte IV | 16-byte tag | ciphertext.
export async function storeFile(id: string, data: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", fileKey(), iv);
  cipher.setAAD(Buffer.from(id));
  const ct = Buffer.concat([cipher.update(data), cipher.final()]);
  await mkdir(path.dirname(fileFor(id)), { recursive: true });
  await writeFile(fileFor(id), Buffer.concat([Buffer.from("MVA1"), iv, cipher.getAuthTag(), ct]), { mode: 0o600 });
  return createHash("sha256").update(data).digest("hex");
}

export async function readStoredFile(id: string): Promise<Buffer> {
  const raw = await readFile(fileFor(id));
  if (raw.subarray(0, 4).toString() !== "MVA1") throw new Error("Unrecognised attachment file.");
  const decipher = createDecipheriv("aes-256-gcm", fileKey(), raw.subarray(4, 16));
  decipher.setAAD(Buffer.from(id));
  decipher.setAuthTag(raw.subarray(16, 32));
  return Buffer.concat([decipher.update(raw.subarray(32)), decipher.final()]);
}

export const removeStoredFile = (id: string) => rm(fileFor(id), { force: true });

export async function attachmentsOf(kind: string, entityId: string) {
  return db.select().from(attachments).where(and(eq(attachments.kind, kind), eq(attachments.entityId, entityId))).orderBy(attachments.filename);
}

// ---------- Clean-up ----------

// Removes everything hanging off an entry that is being deleted.
export async function forgetEntry(kind: string, entityId: string) {
  const files = await db.delete(attachments).where(and(eq(attachments.kind, kind), eq(attachments.entityId, entityId))).returning({ id: attachments.id });
  await Promise.all([
    db.delete(entryTags).where(and(eq(entryTags.kind, kind), eq(entryTags.entityId, entityId))),
    db.delete(favourites).where(and(eq(favourites.kind, kind), eq(favourites.entityId, entityId))),
    db.delete(recentItems).where(and(eq(recentItems.kind, kind), eq(recentItems.entityId, entityId))),
    db.delete(relations).where(or(and(eq(relations.aKind, kind), eq(relations.aId, entityId)), and(eq(relations.bKind, kind), eq(relations.bId, entityId)))),
    forgetEntryIcon(kind, entityId),
    db.delete(breachChecks).where(and(eq(breachChecks.kind, kind), eq(breachChecks.entityId, entityId))),
    db.delete(integrationLinks).where(and(eq(integrationLinks.kind, kind), eq(integrationLinks.entityId, entityId))),
    db.delete(entryNotes).where(and(eq(entryNotes.kind, kind), eq(entryNotes.entityId, entityId))),
    ...files.map((f) => removeStoredFile(f.id)),
  ]);
}

// Database rows go with the organization (cascade); the encrypted files on disk are removed here.
export async function forgetOrgFiles(orgId: string) {
  const files = await db.select({ id: attachments.id }).from(attachments).where(eq(attachments.orgId, orgId));
  await Promise.all(files.map((f) => removeStoredFile(f.id)));
}
