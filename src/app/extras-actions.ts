"use server";

import { revalidatePath } from "next/cache";
import { and, eq, ilike } from "drizzle-orm";
import { db } from "@/db";
import { assets, certificates, credentials, documents, favourites, items, otps, relations } from "@/db/schema";
import { audit, isUuid, requireOrg } from "@/lib/access";
import { isKind, type Kind } from "@/lib/entities";
import { getEntry } from "@/lib/store";
import { labelRefs, setTags } from "@/lib/extras";

const TABLES = { assets, credentials, certificates, documents, otp: otps, items } as const;
const msg = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong.");

async function entryIn(orgId: string, kind: string, id: string, need: "view" | "edit") {
  if (!isKind(kind) || !isUuid(id)) throw new Error("Unknown entry.");
  const ctx = await requireOrg(orgId, need);
  const entry = await getEntry(kind, orgId, id);
  if (!entry) throw new Error("This entry no longer exists.");
  return { ...ctx, entry, kind: kind as Kind };
}

export async function setTagsAction(orgId: string, kind: string, id: string, tags: string[]): Promise<{ tags?: string[]; error?: string }> {
  try {
    const { user, entry } = await entryIn(orgId, kind, id, "edit");
    const saved = await setTags(orgId, kind, id, tags.map(String));
    await audit(user, "entry.tags_changed", { orgId, entityType: kind, entityId: id, detail: `${entry.name}: ${saved.join(", ") || "no tags"}` });
    return { tags: saved };
  } catch (err) { return { error: msg(err) }; }
}

export async function toggleFavouriteAction(orgId: string, kind: string, id: string): Promise<{ favourite?: boolean; error?: string }> {
  try {
    const { user } = await entryIn(orgId, kind, id, "view");
    const where = and(eq(favourites.userId, user.id), eq(favourites.kind, kind), eq(favourites.entityId, id));
    const removed = await db.delete(favourites).where(where).returning();
    if (!removed.length) await db.insert(favourites).values({ userId: user.id, orgId, kind, entityId: id });
    revalidatePath("/");
    return { favourite: !removed.length };
  } catch (err) { return { error: msg(err) }; }
}

// Entries in one organization whose name matches, for the "Add related" picker.
export async function searchEntriesAction(orgId: string, q: string) {
  await requireOrg(orgId, "view");
  const like = `%${q.trim().slice(0, 80).replace(/[\\%_]/g, "\\$&")}%`;
  const results = await Promise.all((Object.keys(TABLES) as Kind[]).map(async (kind) => {
    const t = TABLES[kind] as typeof assets;
    const rows = await db.select({ id: t.id }).from(t).where(and(eq(t.orgId, orgId), ilike(t.name, like))).limit(15);
    return rows.map((r) => ({ kind, entityId: r.id }));
  }));
  return (await labelRefs(results.flat())).slice(0, 40);
}

export async function addRelationAction(orgId: string, kind: string, id: string, otherKind: string, otherId: string, note: string): Promise<{ error?: string }> {
  try {
    const { user, entry } = await entryIn(orgId, kind, id, "edit");
    if (!isKind(otherKind) || !isUuid(otherId)) return { error: "Choose an entry to link." };
    if (otherKind === kind && otherId === id) return { error: "An entry cannot be related to itself." };
    const other = await getEntry(otherKind, orgId, otherId);
    if (!other) return { error: "That entry is not in this organization." };
    // Store each pair one way round so A-B and B-A are the same link.
    const [a, b] = `${kind}:${id}` < `${otherKind}:${otherId}` ? [[kind, id], [otherKind, otherId]] : [[otherKind, otherId], [kind, id]];
    await db.insert(relations).values({ orgId, aKind: a[0], aId: a[1], bKind: b[0], bId: b[1], note: note.trim().slice(0, 200) || null, createdBy: user.id })
      .onConflictDoUpdate({ target: [relations.aKind, relations.aId, relations.bKind, relations.bId], set: { note: note.trim().slice(0, 200) || null } });
    await audit(user, "entry.related", { orgId, entityType: kind, entityId: id, detail: `${entry.name} <-> ${other.name}` });
    revalidatePath(`/orgs/${orgId}/${kind}/${id}`);
    return {};
  } catch (err) { return { error: msg(err) }; }
}

export async function removeRelationAction(orgId: string, kind: string, id: string, relationId: string): Promise<{ error?: string }> {
  try {
    const { user, entry } = await entryIn(orgId, kind, id, "edit");
    if (!isUuid(relationId)) return { error: "Unknown link." };
    await db.delete(relations).where(and(eq(relations.id, relationId), eq(relations.orgId, orgId)));
    await audit(user, "entry.unrelated", { orgId, entityType: kind, entityId: id, detail: entry.name });
    revalidatePath(`/orgs/${orgId}/${kind}/${id}`);
    return {};
  } catch (err) { return { error: msg(err) }; }
}
