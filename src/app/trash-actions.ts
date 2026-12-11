"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { trash } from "@/db/schema";
import { audit, has, isUuid, permsForOrgs, requireOrg } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { isKind } from "@/lib/entities";
import { getEntry } from "@/lib/store";
import { moveToTrash, purgeFromTrash, restoreFromTrash, trashItem } from "@/lib/trash";

const msg = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong.");

// The recycle bin's actions. Moving an entry there needs Delete in its organization, as deleting always
// has; putting it back needs Create and edit; removing it for good needs Delete.

export async function trashEntryAction(orgId: string, kind: string, id: string): Promise<{ ok?: true; trashId?: string; error?: string }> {
  try {
    if (!isKind(kind) || !isUuid(id)) return { error: "Unknown entry." };
    const { user } = await requireOrg(orgId, "delete");
    const existing = await getEntry(kind, orgId, id);
    if (!existing) return { error: "This entry no longer exists." };
    const trashId = await moveToTrash(kind, existing, user.id);
    await audit(user, `${kind}.deleted`, { orgId, entityType: kind, entityId: id, detail: `${existing.name} (moved to the recycle bin)` });
    revalidatePath("/", "layout");
    return { ok: true, trashId };
  } catch (err) { return { error: msg(err) }; }
}

export async function restoreTrashAction(trashId: string): Promise<{ ok?: true; href?: string; error?: string }> {
  try {
    if (!isUuid(trashId)) return { error: "Unknown item." };
    const item = await trashItem(trashId);
    if (!item) return { error: "This item is no longer in the recycle bin." };
    const { user } = await requireOrg(item.orgId, "edit");
    const r = await restoreFromTrash(item, user.id);
    await audit(user, `${r.kind}.restored`, { orgId: r.orgId, entityType: r.kind, entityId: r.id, detail: `${item.name} (from the recycle bin)` });
    revalidatePath("/", "layout");
    return { ok: true, href: `/orgs/${r.orgId}/${r.kind}/${r.id}` };
  } catch (err) { return { error: msg(err) }; }
}

export async function purgeTrashAction(trashId: string): Promise<{ ok?: true; error?: string }> {
  try {
    if (!isUuid(trashId)) return { error: "Unknown item." };
    const item = await trashItem(trashId);
    if (!item) return { ok: true };
    const { user } = await requireOrg(item.orgId, "delete");
    await purgeFromTrash(item);
    await audit(user, `${item.kind}.purged`, { orgId: item.orgId, entityType: item.kind, entityId: item.entityId, detail: `${item.name} (deleted for good from the recycle bin)` });
    revalidatePath("/trash");
    return { ok: true };
  } catch (err) { return { error: msg(err) }; }
}

/** Empties the recycle bin of everything in the organizations where you may delete. */
export async function emptyTrashAction(): Promise<{ ok?: true; count?: number; error?: string }> {
  try {
    const user = await requireUser();
    const orgIds = [...new Set((await db.select({ orgId: trash.orgId }).from(trash)).map((r) => r.orgId))];
    if (!orgIds.length) return { ok: true, count: 0 };
    const { organizations } = await import("@/db/schema");
    const orgs = await db.select({ id: organizations.id, ownerId: organizations.ownerId }).from(organizations).where(inArray(organizations.id, orgIds));
    const perms = await permsForOrgs(user, orgs);
    const allowed = orgs.filter((o) => has(perms[o.id], "delete")).map((o) => o.id);
    if (!allowed.length) return { error: "You do not have permission to delete in any organization with items in the recycle bin." };
    const items = await db.select().from(trash).where(inArray(trash.orgId, allowed));
    for (const item of items) await purgeFromTrash(item);
    for (const orgId of allowed) {
      const n = items.filter((i) => i.orgId === orgId).length;
      if (n) await audit(user, "trash.emptied", { orgId, detail: `${n} item${n === 1 ? "" : "s"} deleted for good` });
    }
    revalidatePath("/trash");
    return { ok: true, count: items.length };
  } catch (err) { return { error: msg(err) }; }
}

/** For the entry page's Undo: whether this entry is in the bin, and its bin id. */
export async function trashIdFor(kind: string, entityId: string): Promise<string | null> {
  if (!isKind(kind) || !isUuid(entityId)) return null;
  const [row] = await db.select({ id: trash.id }).from(trash).where(and(eq(trash.kind, kind), eq(trash.entityId, entityId))).limit(1);
  return row?.id ?? null;
}
