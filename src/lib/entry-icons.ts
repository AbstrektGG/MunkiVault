import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { entryIcons } from "@/db/schema";
import { iconSpec, type IconChoice } from "./icon-library";

// Custom icon choices for a set of entries, keyed "kind:id".
export async function iconChoices(refs: { kind: string; id: string }[]): Promise<Map<string, IconChoice>> {
  const out = new Map<string, IconChoice>();
  if (!refs.length) return out;
  const ids = [...new Set(refs.map((r) => r.id))];
  for (let i = 0; i < ids.length; i += 1000) {
    const rows = await db.select().from(entryIcons).where(inArray(entryIcons.entityId, ids.slice(i, i + 1000)));
    for (const r of rows) out.set(`${r.kind}:${r.entityId}`, { icon: r.icon, color: r.color, imageId: r.imageId });
  }
  return out;
}

export async function orgIconChoices(orgId: string): Promise<Map<string, IconChoice>> {
  const rows = await db.select().from(entryIcons).where(eq(entryIcons.orgId, orgId));
  return new Map(rows.map((r) => [`${r.kind}:${r.entityId}`, { icon: r.icon, color: r.color, imageId: r.imageId }]));
}

export async function iconChoice(kind: string, id: string): Promise<IconChoice | null> {
  const [r] = await db.select().from(entryIcons).where(and(eq(entryIcons.kind, kind), eq(entryIcons.entityId, id))).limit(1);
  return r ? { icon: r.icon, color: r.color, imageId: r.imageId } : null;
}

// Replaces the default icon key of each item with its custom icon, if it has one.
export async function applyIcons<T extends { kind: string; icon: string } & ({ id: string } | { entityId: string })>(list: T[]): Promise<T[]> {
  const idOf = (x: T) => ("id" in x ? x.id : x.entityId) as string;
  const choices = await iconChoices(list.map((x) => ({ kind: x.kind, id: idOf(x) })));
  return list.map((x) => ({ ...x, icon: iconSpec(x.icon, choices.get(`${x.kind}:${idOf(x)}`)) }));
}

export const forgetEntryIcon = (kind: string, id: string) => db.delete(entryIcons).where(and(eq(entryIcons.kind, kind), eq(entryIcons.entityId, id)));
