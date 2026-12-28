import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { credentials, folders, items } from "@/db/schema";
import { defFor, ITEM_TYPES } from "./entities";
import { createEntry, parseForm } from "./store";
import type { ImportEntry, ParsedImport } from "./import-format";

export type ImportSummary = {
  total: number; imported: number; skipped: number; failed: { name: string; reason: string }[];
  byType: Record<string, number>; folders: string[]; extraSecrets: number; multiFolder: number; warnings: string[];
};

const typeLabel = (e: ImportEntry) => (e.kind === "credentials" ? "Username and password" : ITEM_TYPES[e.type!]?.label ?? "Entry");

export function summarise(parsed: ParsedImport, root: string): ImportSummary {
  const byType: Record<string, number> = {};
  const paths = new Set<string>();
  for (const e of parsed.entries) {
    byType[typeLabel(e)] = (byType[typeLabel(e)] ?? 0) + 1;
    const p = [root, ...e.path].filter(Boolean);
    for (let i = 1; i <= p.length; i++) paths.add(p.slice(0, i).join(" / "));
  }
  return {
    total: parsed.entries.length, imported: 0, skipped: 0, failed: [], byType, folders: [...paths].sort(),
    extraSecrets: parsed.entries.filter((e) => e.extraSecrets.length).length, multiFolder: parsed.multiFolder, warnings: parsed.warnings,
  };
}

function formFor(kind: "credentials" | "items", type: string | undefined, values: Record<string, string>) {
  const fd = new FormData();
  for (const f of defFor(kind, type).fields) {
    let v = values[f.name] ?? "";
    if (f.name === "name") v = v.slice(0, 500) || "Untitled";
    else if (f.kind === "text" && v.length > 500) v = v.slice(0, 500);
    else if (f.kind === "select" && f.options && v && !f.options.some(([o]) => o === v)) v = "";
    fd.set(f.name, v);
  }
  return fd;
}

export async function importEntries(orgId: string, parsed: ParsedImport, opts: { root: string; skipDuplicates: boolean; app: string }, userId: string): Promise<ImportSummary> {
  const summary = summarise(parsed, opts.root);
  const folderIds = new Map<string, string | null>([["", null]]);
  async function folderFor(path: string[]): Promise<string | null> {
    let parent: string | null = null, key = "";
    for (const name of path.map((n) => n.slice(0, 100))) {
      key += `/${name}`;
      if (folderIds.has(key)) { parent = folderIds.get(key)!; continue; }
      const [found] = await db.select({ id: folders.id }).from(folders)
        .where(and(eq(folders.orgId, orgId), parent ? eq(folders.parentId, parent) : isNull(folders.parentId), eq(folders.name, name))).limit(1);
      const id: string = found?.id ?? (await db.insert(folders).values({ orgId, name, parentId: parent }).returning({ id: folders.id }))[0].id;
      folderIds.set(key, id); parent = id;
    }
    return parent;
  }
  async function exists(kind: "credentials" | "items", name: string, folderId: string | null) {
    const t = kind === "credentials" ? credentials : items;
    const [row] = await db.select({ id: t.id }).from(t).where(and(eq(t.orgId, orgId), eq(t.name, name), folderId ? eq(t.folderId, folderId) : isNull(t.folderId))).limit(1);
    return Boolean(row);
  }
  async function create(kind: "credentials" | "items", type: string | undefined, values: Record<string, string>, folderId: string | null) {
    try {
      return await createEntry(kind, orgId, await parseForm(kind, orgId, formFor(kind, type, values), null, type), userId, folderId, type);
    } catch (err) {
      // An unreadable one-time code should not lose the whole record.
      if (values.totp) return create(kind, type, { ...values, totp: "", notes: [values.notes, `_The one-time code from ${opts.app} could not be read and was left out._`].filter(Boolean).join("\n\n") }, folderId);
      throw err;
    }
  }

  for (const e of parsed.entries) {
    const name = (e.values.name || "Untitled").slice(0, 500);
    try {
      const folderId = await folderFor([opts.root, ...e.path].filter(Boolean));
      if (opts.skipDuplicates && await exists(e.kind, name, folderId)) { summary.skipped++; continue; }
      await create(e.kind, e.type, e.values, folderId);
      if (e.extraSecrets.length) {
        await create("items", "secret", { name: `${name} (other fields)`.slice(0, 500), secret: e.extraSecrets.map(([k, v]) => `${k}: ${v}`).join("\n"),
          notes: `Fields from the ${opts.app} record "${name}" that have no place in its MunkiVault entry type.` }, folderId);
      }
      summary.imported++;
    } catch (err) {
      summary.failed.push({ name, reason: err instanceof Error ? err.message : "Could not be imported." });
    }
  }
  return summary;
}
