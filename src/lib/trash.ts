import "server-only";
import { and, asc, eq, inArray, lt, sql } from "drizzle-orm";
import { getTableColumns } from "drizzle-orm";
import { db } from "@/db";
import { assetCredentials, certificates, checklistRuns, credentials, folders, itemCredentials, revisions, trash, type TrashLinks } from "@/db/schema";
import type { Kind } from "./entities";
import { TABLES, snapshotOf, writeRevision, type Entry } from "./store";
import { forgetEntry } from "./extras";
import { retentionSettings } from "./settings";

// The recycle bin.
//
// Deleting an entry moves its stored row here, secrets still encrypted, and takes it out of its table, so
// nothing that lists, searches or reports on the vault sees it. Rows that refer to it only by id (tags,
// attachments, favourites, its version history) are left in place, so a restore brings them all back.
// Links that a database delete would cut are noted first and put back on restore, where the other side
// still exists. Emptying the bin, or the retention under Settings running out, is what removes it for good.

export type TrashRow = typeof trash.$inferSelect;

/** Moves an entry to the recycle bin. Returns the bin row's id. */
export async function moveToTrash(kind: Kind, existing: Entry, userId: string): Promise<string> {
  const t = TABLES[kind];
  return db.transaction(async (tx) => {
    const links: TrashLinks = {};
    if (kind === "assets") {
      links.credentialIds = (await tx.select({ id: assetCredentials.credentialId }).from(assetCredentials)
        .where(eq(assetCredentials.assetId, existing.id)).orderBy(asc(assetCredentials.position))).map((r) => r.id);
      links.linkedCertificates = (await tx.select({ id: certificates.id }).from(certificates).where(eq(certificates.assetId, existing.id))).map((r) => r.id);
      links.checklistRuns = (await tx.select({ id: checklistRuns.id }).from(checklistRuns).where(eq(checklistRuns.assetId, existing.id))).map((r) => r.id);
    }
    if (kind === "items") {
      const ids = (await tx.select({ id: itemCredentials.credentialId }).from(itemCredentials)
        .where(eq(itemCredentials.itemId, existing.id)).orderBy(asc(itemCredentials.position))).map((r) => r.id);
      if (ids.length) links.credentialIds = ids;
    }
    if (kind === "credentials") {
      links.assetIds = (await tx.select({ id: assetCredentials.assetId }).from(assetCredentials).where(eq(assetCredentials.credentialId, existing.id))).map((r) => r.id);
      const itemIds = (await tx.select({ id: itemCredentials.itemId }).from(itemCredentials).where(eq(itemCredentials.credentialId, existing.id))).map((r) => r.id);
      if (itemIds.length) links.itemIds = itemIds;
    }
    await writeRevision(tx, kind, existing.orgId, existing.id, existing.version + 1, "delete", snapshotOf(kind, existing), userId);
    const [row] = await tx.insert(trash).values({
      orgId: existing.orgId, kind, entityId: existing.id, name: existing.name,
      type: (existing.type as string | null | undefined) ?? null, folderId: (existing.folderId as string | null | undefined) ?? null,
      row: JSON.parse(JSON.stringify(existing)), links, deletedBy: userId,
    }).returning({ id: trash.id });
    await tx.delete(t).where(eq(t.id, existing.id));
    return row.id;
  });
}

/** Puts an entry back where it was. Returns its kind, organization and id. */
export async function restoreFromTrash(item: TrashRow, userId: string): Promise<{ kind: Kind; orgId: string; id: string }> {
  const kind = item.kind as Kind;
  const t = TABLES[kind];
  const cols = getTableColumns(t) as Record<string, { columnType: string }>;
  return db.transaction(async (tx) => {
    const values: Record<string, unknown> = {};
    for (const [key, col] of Object.entries(cols)) {
      if (!(key in item.row)) continue;
      const v = item.row[key];
      values[key] = col.columnType === "PgTimestamp" && v ? new Date(String(v)) : v;
    }
    // Its folder and its system may have been deleted while it waited.
    if (values.folderId) {
      const [f] = await tx.select({ id: folders.id }).from(folders).where(and(eq(folders.id, String(values.folderId)), eq(folders.orgId, item.orgId))).limit(1);
      if (!f) values.folderId = null;
    }
    if (values.assetId) {
      const [a] = await tx.select({ id: TABLES.assets.id }).from(TABLES.assets).where(eq(TABLES.assets.id, String(values.assetId))).limit(1);
      if (!a) values.assetId = null;
    }
    // Version history carries on from where it stopped, with the restore as its own version.
    const [{ max }] = await tx.select({ max: sql<number>`coalesce(max(${revisions.version}), 0)` }).from(revisions)
      .where(and(eq(revisions.entityType, kind), eq(revisions.entityId, item.entityId)));
    values.version = Number(max) + 1;
    values.updatedAt = new Date();
    values.updatedBy = userId;
    await tx.insert(t).values(values);
    await writeRevision(tx, kind, item.orgId, item.entityId, Number(values.version), "restore", snapshotOf(kind, values as Entry), userId);

    const links = item.links ?? {};
    const still = async (table: typeof credentials | typeof certificates | typeof checklistRuns, ids: string[] | undefined) =>
      ids?.length ? (await tx.select({ id: table.id }).from(table).where(and(inArray(table.id, ids), eq(table.orgId, item.orgId)))).map((r) => r.id) : [];
    if (kind === "assets") {
      const creds = await still(credentials, links.credentialIds);
      const order = (links.credentialIds ?? []).filter((id) => creds.includes(id));
      if (order.length) await tx.insert(assetCredentials).values(order.map((credentialId, position) => ({ assetId: item.entityId, credentialId, position }))).onConflictDoNothing();
      const certIds = await still(certificates, links.linkedCertificates);
      if (certIds.length) await tx.update(certificates).set({ assetId: item.entityId }).where(and(inArray(certificates.id, certIds), sql`${certificates.assetId} is null`));
      const runIds = await still(checklistRuns, links.checklistRuns);
      if (runIds.length) await tx.update(checklistRuns).set({ assetId: item.entityId }).where(and(inArray(checklistRuns.id, runIds), sql`${checklistRuns.assetId} is null`));
    }
    if (kind === "items" && links.credentialIds?.length) {
      const creds = await still(credentials, links.credentialIds);
      const order = links.credentialIds.filter((id) => creds.includes(id));
      if (order.length) await tx.insert(itemCredentials).values(order.map((credentialId, position) => ({ itemId: item.entityId, credentialId, position }))).onConflictDoNothing();
    }
    if (kind === "credentials" && links.itemIds?.length) {
      const live = (await tx.select({ id: TABLES.items.id }).from(TABLES.items).where(inArray(TABLES.items.id, links.itemIds))).map((r: { id: string }) => r.id);
      for (const itemId of live) {
        const [{ next }] = await tx.select({ next: sql<number>`coalesce(max(${itemCredentials.position}) + 1, 0)` }).from(itemCredentials).where(eq(itemCredentials.itemId, itemId));
        await tx.insert(itemCredentials).values({ itemId, credentialId: item.entityId, position: Number(next) }).onConflictDoNothing();
      }
    }
    if (kind === "credentials" && links.assetIds?.length) {
      const live = (await tx.select({ id: TABLES.assets.id }).from(TABLES.assets).where(inArray(TABLES.assets.id, links.assetIds))).map((r: { id: string }) => r.id);
      for (const assetId of live) {
        const [{ next }] = await tx.select({ next: sql<number>`coalesce(max(${assetCredentials.position}) + 1, 0)` }).from(assetCredentials).where(eq(assetCredentials.assetId, assetId));
        await tx.insert(assetCredentials).values({ assetId, credentialId: item.entityId, position: Number(next) }).onConflictDoNothing();
      }
    }
    await tx.delete(trash).where(eq(trash.id, item.id));
    return { kind, orgId: item.orgId, id: item.entityId };
  });
}

/** Removes a binned entry for good: its attachments, tags and version history go with it. */
export async function purgeFromTrash(item: Pick<TrashRow, "id" | "kind" | "entityId">) {
  await forgetEntry(item.kind, item.entityId);
  await db.delete(revisions).where(and(eq(revisions.entityType, item.kind), eq(revisions.entityId, item.entityId)));
  await db.delete(trash).where(eq(trash.id, item.id));
}

export async function trashItem(id: string): Promise<TrashRow | null> {
  const [row] = await db.select().from(trash).where(eq(trash.id, id)).limit(1);
  return row ?? null;
}

/**
 * Applies the retention settings (Settings, Retention): empties the recycle bin of what is older than its
 * limit or beyond its size, and trims version history by age and by count. The newest version of every
 * entry is always kept. Run daily by the background jobs, and when the settings are saved.
 */
export async function applyRetention(now = new Date()): Promise<{ purged: number; versions: number }> {
  const s = await retentionSettings();
  let purged = 0;
  if (s.binDays !== null) {
    const old = await db.select({ id: trash.id, kind: trash.kind, entityId: trash.entityId }).from(trash)
      .where(lt(trash.deletedAt, new Date(now.getTime() - s.binDays * 86_400_000)));
    for (const item of old) { await purgeFromTrash(item); purged++; }
  }
  if (s.binMaxItems !== null) {
    // Per organization: the newest binMaxItems stay, older ones go.
    const over = await db.execute<{ id: string; kind: string; entity_id: string }>(sql`
      select id, kind, entity_id from (
        select id, kind, entity_id, row_number() over (partition by org_id order by deleted_at desc) as n from trash
      ) ranked where n > ${s.binMaxItems}`);
    for (const r of over) { await purgeFromTrash({ id: r.id, kind: r.kind, entityId: r.entity_id }); purged++; }
  }
  let versions = 0;
  if (s.historyDays !== null) {
    const cutoff = new Date(now.getTime() - s.historyDays * 86_400_000);
    const gone = await db.execute(sql`
      delete from revisions r where r.created_at < ${cutoff}
        and r.version < (select max(r2.version) from revisions r2 where r2.entity_type = r.entity_type and r2.entity_id = r.entity_id)
      returning r.id`);
    versions += gone.length;
  }
  if (s.historyMaxVersions !== null) {
    const gone = await db.execute(sql`
      delete from revisions where id in (
        select id from (
          select id, row_number() over (partition by entity_type, entity_id order by version desc) as n from revisions
        ) ranked where n > ${s.historyMaxVersions}
      ) returning id`);
    versions += gone.length;
  }
  return { purged, versions };
}
