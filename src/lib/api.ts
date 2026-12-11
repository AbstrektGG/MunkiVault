import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { folders, organizations } from "@/db/schema";
import { accessibleOrgs, audit, isUuid, permsFor, type Org } from "./access";
import { allowsOrg, ApiError, hasScope, type ApiCaller } from "./api-keys";
import { decryptSecret, otpCode, type OtpAlgorithm } from "./crypto";
import { defFor, FOLDER_ICONS, isItemType, isKind, ITEM_TYPES, type Kind } from "./entities";
import { upcomingExpirations } from "./expirations";
import { deleteFolder, descendantIds, getFolder, listFolders, moveEntry, pathTo, resolveFolder } from "./folders";
import { linkedCredentials, setLinkedCredentials } from "./credentials";
import { createNote, deleteNote, getNote, notesOf, updateNote, type Note } from "./notes";
import { countEntries, createEntry, deleteEntry, getEntry, listEntries, parseForm, updateEntry, type Entry } from "./store";
import type { Perm } from "./permissions";
import { isLicensed, READ_ONLY_MESSAGE } from "./licence";

const WRITES: Perm[] = ["edit", "delete", "manage"];
async function writable() {
  if (!(await isLicensed())) throw new ApiError(403, READ_ONLY_MESSAGE, "read_only");
}

export type ApiRequest = { method: string; path: string[]; query: URLSearchParams; body: unknown; origin: string };
export type ApiResult = { status: number; body: unknown };

const ok = (body: unknown, status = 200): ApiResult => ({ status, body });
const KIND_ALIASES: Record<string, Kind> = { systems: "assets", passwords: "credentials" };
const tag = (c: ApiCaller) => ` (API key: ${c.key.name})`;

// Runs a validation step; its errors are the caller's fault, so they become 400 responses.
async function valid<T>(fn: () => Promise<T> | T): Promise<T> {
  try { return await fn(); } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(400, err instanceof Error ? err.message : "The request is not valid.", "invalid");
  }
}

function need(c: ApiCaller, scope: "read" | "write" | "secrets") {
  if (!hasScope(c.key, scope)) throw new ApiError(403, `This API key does not have the "${scope}" permission.`, "forbidden");
}

// An organization the key may reach, with the creator's permission `perm`. Personal vaults never are.
async function orgFor(c: ApiCaller, orgId: string, perm: Perm): Promise<Org> {
  const missing = new ApiError(404, "Organization not found.", "not_found");
  if (!isUuid(orgId) || !allowsOrg(c.key, orgId)) throw missing;
  const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1);
  if (!org || org.ownerId) throw missing;
  const perms = await permsFor(c.user, org);
  if (!perms.length) throw missing;
  if (WRITES.includes(perm)) await writable();
  if (!perms.includes(perm)) throw new ApiError(403, `You do not have the "${perm}" permission in this organization.`, "forbidden");
  return org;
}

async function orgsFor(c: ApiCaller) {
  return (await accessibleOrgs(c.user)).filter((o) => !o.ownerId && allowsOrg(c.key, o.id));
}

function kindOf(raw: string): Kind {
  const k = KIND_ALIASES[raw] ?? raw;
  if (!isKind(k)) throw new ApiError(404, `Unknown entry kind "${raw}". Use assets, credentials, certificates, documents, otp or items.`, "not_found");
  return k;
}

function paging(q: URLSearchParams) {
  const limit = Math.min(500, Math.max(1, Number(q.get("limit")) || 100));
  const offset = Math.max(0, Number(q.get("offset")) || 0);
  return { limit, offset };
}

function page<T>(rows: T[], q: URLSearchParams) {
  const { limit, offset } = paging(q);
  return { data: rows.slice(offset, offset + limit), total: rows.length, limit, offset };
}

function bool(q: URLSearchParams, name: string) {
  return ["1", "true", "yes"].includes((q.get(name) ?? "").toLowerCase());
}

function iso(v: unknown) { return v instanceof Date ? v.toISOString() : v ?? null; }

function orgJson(o: Org, perms?: Perm[]) {
  return { id: o.id, name: o.name, kind: o.kind, description: o.description, createdAt: iso(o.createdAt), updatedAt: iso(o.updatedAt), ...(perms ? { permissions: perms } : {}) };
}

// ---------- Entries ----------

async function entryJson(c: ApiCaller, kind: Kind, e: Entry, origin: string, withSecrets: boolean) {
  const fields: Record<string, unknown> = {};
  const secrets: Record<string, unknown> = {};
  for (const f of defFor(kind, e.type).fields) {
    if (f.name === "name") continue;
    if (f.kind === "secret") secrets[f.name] = withSecrets ? (e[f.name] ? decryptSecret(String(e[f.name])) : null) : Boolean(e[f.name]);
    else fields[f.name] = e[f.name] ?? null;
  }
  const out: Record<string, unknown> = {
    id: e.id, kind, ...(kind === "items" ? { type: e.type, typeLabel: ITEM_TYPES[String(e.type)]?.label } : {}),
    name: e.name, folderId: e.folderId ?? null, version: e.version, createdAt: iso(e.createdAt), updatedAt: iso(e.updatedAt),
    url: `${origin}/orgs/${e.orgId}/${kind}/${e.id}`, fields,
  };
  if (Object.keys(secrets).length) out.secrets = secrets;
  if (kind === "assets") out.credentialIds = (await linkedCredentials(e.id)).map((x) => x.id);
  return out;
}

const EXTRA_KEYS = new Set(["folderId", "type", "version", "credentialIds", "name"]);

// Turns a JSON body into the form data the web forms submit, so the API validates exactly as the UI does.
// On update, fields left out keep their value; null clears a field.
function formFromJson(kind: Kind, type: unknown, body: Record<string, unknown>, existing: Entry | null) {
  const defs = defFor(kind, existing?.type ?? type).fields;
  const names = new Set(defs.map((f) => f.name));
  const unknown = Object.keys(body).filter((k) => !names.has(k) && !EXTRA_KEYS.has(k));
  if (unknown.length) throw new ApiError(400, `Unknown field${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}. Valid fields: ${[...names].join(", ")}.`, "invalid");
  const fd = new FormData();
  for (const f of defs) {
    if (f.name in body) {
      const v = body[f.name];
      if (v === null || v === "") { fd.set(f.name, ""); if (f.kind === "secret") fd.set(`clear_${f.name}`, "on"); continue; }
      if (!["string", "number", "boolean"].includes(typeof v)) throw new ApiError(400, `${f.name} must be a string or number.`, "invalid");
      fd.set(f.name, String(v));
    } else if (existing) {
      if (f.kind !== "secret") fd.set(f.name, existing[f.name] === null || existing[f.name] === undefined ? "" : String(existing[f.name]));
    } else if (f.kind === "select" && f.required && f.options?.length) {
      fd.set(f.name, f.options[0][0]);
    }
  }
  if (kind === "assets" && "credentialIds" in body && !("credentialSource" in body)) {
    const ids = body.credentialIds;
    fd.set("credentialSource", Array.isArray(ids) && ids.length ? "linked" : existing?.credentialSource === "linked" ? "none" : String(existing?.credentialSource ?? "none"));
  }
  return fd;
}

function credentialIdsOf(body: Record<string, unknown>): string[] | undefined {
  if (!("credentialIds" in body)) return undefined;
  const v = body.credentialIds;
  if (!Array.isArray(v) || !v.every(isUuid)) throw new ApiError(400, "credentialIds must be an array of credential ids.", "invalid");
  return v as string[];
}

async function folderOf(orgId: string, body: Record<string, unknown>, key = "folderId") {
  if (!(key in body)) return undefined;
  const v = body[key];
  if (v !== null && typeof v !== "string") throw new ApiError(400, `${key} must be a folder id or null.`, "invalid");
  return valid(() => resolveFolder(orgId, v ?? ""));
}

async function listKind(c: ApiCaller, org: Org, kind: Kind, r: ApiRequest) {
  let rows = await listEntries(kind, org.id);
  const q = (r.query.get("q") ?? "").trim().toLowerCase();
  const folder = r.query.get("folder_id");
  const type = r.query.get("type");
  const since = r.query.get("updated_since");
  if (q) rows = rows.filter((e) => e.name.toLowerCase().includes(q));
  if (folder) rows = rows.filter((e) => (folder === "root" ? !e.folderId : e.folderId === folder));
  if (type && kind === "items") rows = rows.filter((e) => e.type === type);
  if (since) {
    const t = Date.parse(since);
    if (Number.isNaN(t)) throw new ApiError(400, "updated_since must be an ISO date or date-time.", "invalid");
    rows = rows.filter((e) => new Date(e.updatedAt).getTime() >= t);
  }
  const p = page(rows, r.query);
  return { ...p, data: await Promise.all(p.data.map((e) => entryJson(c, kind, e, r.origin, false))) };
}

async function readEntry(c: ApiCaller, org: Org, kind: Kind, id: string) {
  const e = await getEntry(kind, org.id, id);
  if (!e) throw new ApiError(404, "Entry not found.", "not_found");
  return e;
}

async function entryRoutes(c: ApiCaller, r: ApiRequest, orgId: string, kindRaw: string, id?: string, sub?: string, subId?: string): Promise<ApiResult> {
  const kind = kindOf(kindRaw);
  const body = (r.body ?? {}) as Record<string, unknown>;

  if (!id) {
    if (r.method === "GET") { need(c, "read"); return ok(await listKind(c, await orgFor(c, orgId, "view"), kind, r)); }
    if (r.method === "POST") {
      need(c, "write");
      const org = await orgFor(c, orgId, "edit");
      if (kind === "items" && !isItemType(body.type)) throw new ApiError(400, `items need a "type": one of ${Object.keys(ITEM_TYPES).join(", ")}.`, "invalid");
      const type = kind === "items" ? String(body.type) : undefined;
      const values = await valid(() => parseForm(kind, org.id, formFromJson(kind, type, body, null), null, type));
      const folderId = (await folderOf(org.id, body)) ?? null;
      const ids = credentialIdsOf(body);
      const newId = await createEntry(kind, org.id, values, c.user.id, folderId, type);
      if (kind === "assets" && ids?.length) await valid(() => setLinkedCredentials({ id: newId, orgId: org.id }, ids));
      await audit(c.user, `${kind}.created`, { orgId: org.id, entityType: kind, entityId: newId, detail: `${values.name}${tag(c)}` });
      revalidatePath("/", "layout");
      return ok(await entryJson(c, kind, (await getEntry(kind, org.id, newId))!, r.origin, false), 201);
    }
    throw new ApiError(405, "Use GET or POST here.", "method_not_allowed");
  }

  if (sub === "otp") {
    if (r.method !== "GET") throw new ApiError(405, "Use GET here.", "method_not_allowed");
    need(c, "read"); need(c, "secrets");
    const org = await orgFor(c, orgId, "reveal");
    const e = await readEntry(c, org, kind, id);
    if ((kind !== "credentials" && kind !== "otp") || !e.totp) throw new ApiError(404, "This entry has no one-time code.", "not_found");
    const settings = kind === "otp" ? { algorithm: e.algorithm as OtpAlgorithm, digits: Number(e.digits), period: Number(e.period) } : undefined;
    const code = otpCode(decryptSecret(String(e.totp)), Date.now(), settings);
    await audit(c.user, "credentials.totp_generated", { orgId: org.id, entityType: kind, entityId: e.id, detail: `${e.name}${tag(c)}` });
    return ok({ code: code.code, next: code.next, remaining: code.remaining, period: code.period, digits: code.digits });
  }

  if (sub === "notes") return noteRoutes(c, r, orgId, kind, id, subId);
  if (sub) throw new ApiError(404, "Not found.", "not_found");

  if (r.method === "GET") {
    need(c, "read");
    const withSecrets = bool(r.query, "include_secrets");
    if (withSecrets) need(c, "secrets");
    const org = await orgFor(c, orgId, withSecrets ? "reveal" : "view");
    const e = await readEntry(c, org, kind, id);
    if (withSecrets) {
      const names = defFor(kind, e.type).fields.filter((f) => f.kind === "secret" && e[f.name]).map((f) => f.label);
      if (names.length) await audit(c.user, kind === "items" ? "items.revealed" : "credentials.revealed", { orgId: org.id, entityType: kind, entityId: e.id, detail: `${e.name}: ${names.join(", ")}${tag(c)}` });
    }
    return ok(await entryJson(c, kind, e, r.origin, withSecrets));
  }
  if (r.method === "PATCH" || r.method === "PUT") {
    need(c, "write");
    const org = await orgFor(c, orgId, "edit");
    const e = await readEntry(c, org, kind, id);
    if (body.version !== undefined && Number(body.version) !== e.version) throw new ApiError(409, `The entry is at version ${e.version}; someone else changed it.`, "conflict");
    if (body.type !== undefined && body.type !== e.type) throw new ApiError(400, "An entry's type cannot be changed.", "invalid");
    const values = await valid(() => parseForm(kind, org.id, formFromJson(kind, e.type, body, e), e));
    const folderId = await folderOf(org.id, body);
    const ids = credentialIdsOf(body);
    const changed = await updateEntry(kind, e, values, c.user.id);
    if (changed) await audit(c.user, `${kind}.updated`, { orgId: org.id, entityType: kind, entityId: e.id, detail: `${values.name}${tag(c)}` });
    if (folderId !== undefined && folderId !== (e.folderId ?? null)) {
      await moveEntry(kind, e.id, folderId);
      await audit(c.user, `${kind}.moved`, { orgId: org.id, entityType: kind, entityId: e.id, detail: `${values.name}${tag(c)}` });
    }
    if (kind === "assets" && ids && await valid(() => setLinkedCredentials({ id: e.id, orgId: org.id }, values.credentialSource === "linked" ? ids : []))) {
      await audit(c.user, "assets.credentials_linked", { orgId: org.id, entityType: "assets", entityId: e.id, detail: `${values.name}: ${ids.length} linked${tag(c)}` });
    }
    revalidatePath("/", "layout");
    return ok(await entryJson(c, kind, (await getEntry(kind, org.id, e.id))!, r.origin, false));
  }
  if (r.method === "DELETE") {
    need(c, "write");
    const org = await orgFor(c, orgId, "delete");
    const e = await readEntry(c, org, kind, id);
    await deleteEntry(kind, e, c.user.id);
    await audit(c.user, `${kind}.deleted`, { orgId: org.id, entityType: kind, entityId: e.id, detail: `${e.name}${tag(c)}` });
    revalidatePath("/", "layout");
    return ok({ deleted: true, id: e.id, recycleBin: true });
  }
  throw new ApiError(405, "Use GET, PATCH or DELETE here.", "method_not_allowed");
}

// ---------- Notes ----------

const noteJson = (n: Note) => ({ id: n.id, title: n.title, content: n.content, position: n.position, version: n.version, createdAt: iso(n.createdAt), updatedAt: iso(n.updatedAt) });

function noteText(body: Record<string, unknown>, key: "title" | "content", fallback?: string) {
  const v = body[key];
  if (v === undefined) { if (fallback === undefined) throw new ApiError(400, `${key} is required.`, "invalid"); return fallback; }
  if (typeof v !== "string") throw new ApiError(400, `${key} must be a string.`, "invalid");
  return v;
}

async function noteRoutes(c: ApiCaller, r: ApiRequest, orgId: string, kind: Kind, entryId: string, noteId?: string): Promise<ApiResult> {
  const body = (r.body ?? {}) as Record<string, unknown>;
  const write = r.method !== "GET";
  need(c, write ? "write" : "read");
  const org = await orgFor(c, orgId, r.method === "DELETE" ? "delete" : write ? "edit" : "view");
  const e = await readEntry(c, org, kind, entryId);
  if (!noteId) {
    if (r.method === "GET") return ok({ data: (await notesOf(kind, e.id)).map(noteJson) });
    if (r.method === "POST") {
      const n = await valid(() => createNote(org.id, kind, e.id, noteText(body, "title"), noteText(body, "content", ""), c.user.id));
      await audit(c.user, "notes.created", { orgId: org.id, entityType: kind, entityId: e.id, detail: `${e.name}: ${n.title}${tag(c)}` });
      revalidatePath("/", "layout");
      return ok(noteJson(n), 201);
    }
    throw new ApiError(405, "Use GET or POST here.", "method_not_allowed");
  }
  const n = await getNote(org.id, noteId);
  if (!n || n.entityId !== e.id || n.kind !== kind) throw new ApiError(404, "Note not found.", "not_found");
  if (r.method === "GET") return ok(noteJson(n));
  if (r.method === "PATCH" || r.method === "PUT") {
    if (body.version !== undefined && Number(body.version) !== n.version) throw new ApiError(409, `The note is at version ${n.version}; someone else changed it.`, "conflict");
    const changed = await valid(() => updateNote(n, noteText(body, "title", n.title), noteText(body, "content", n.content), c.user.id));
    if (changed) await audit(c.user, "notes.updated", { orgId: org.id, entityType: kind, entityId: e.id, detail: `${e.name}: ${noteText(body, "title", n.title)}${tag(c)}` });
    revalidatePath("/", "layout");
    return ok(noteJson((await getNote(org.id, n.id))!));
  }
  if (r.method === "DELETE") {
    await deleteNote(n, c.user.id);
    await audit(c.user, "notes.deleted", { orgId: org.id, entityType: kind, entityId: e.id, detail: `${e.name}: ${n.title}${tag(c)}` });
    revalidatePath("/", "layout");
    return ok({ deleted: true, id: n.id });
  }
  throw new ApiError(405, "Use GET, PATCH or DELETE here.", "method_not_allowed");
}

// ---------- Folders ----------

async function folderRoutes(c: ApiCaller, r: ApiRequest, orgId: string, folderId?: string): Promise<ApiResult> {
  const body = (r.body ?? {}) as Record<string, unknown>;
  const write = r.method !== "GET";
  need(c, write ? "write" : "read");
  const org = await orgFor(c, orgId, r.method === "DELETE" ? "delete" : write ? "edit" : "view");
  const all = await listFolders(org.id);
  const json = (f: (typeof all)[number]) => ({ id: f.id, name: f.name, parentId: f.parentId, icon: f.icon, path: pathTo(all, f.id).map((p) => p.name).join(" / ") });
  const nameOf = (fallback?: string) => {
    const v = body.name === undefined ? fallback : body.name;
    if (typeof v !== "string" || !v.trim() || v.trim().length > 120) throw new ApiError(400, "name is required (up to 120 characters).", "invalid");
    return v.trim();
  };
  const iconOf = (fallback: string) => {
    const v = body.icon === undefined ? fallback : body.icon;
    if (typeof v !== "string" || !FOLDER_ICONS.some(([x]) => x === v)) throw new ApiError(400, `icon must be one of ${FOLDER_ICONS.map(([x]) => x).join(", ")}.`, "invalid");
    return v;
  };
  if (!folderId) {
    if (r.method === "GET") return ok({ data: all.map(json).sort((a, b) => a.path.localeCompare(b.path)) });
    if (r.method === "POST") {
      const name = nameOf(), icon = iconOf("folder");
      const parentId = (await folderOf(org.id, body, "parentId")) ?? null;
      const [row] = await db.insert(folders).values({ orgId: org.id, name, icon, parentId }).returning();
      await audit(c.user, "folder.created", { orgId: org.id, entityType: "folders", entityId: row.id, detail: `${name}${tag(c)}` });
      revalidatePath("/", "layout");
      return ok({ ...json(row), path: [...pathTo(all, parentId).map((p) => p.name), name].join(" / ") }, 201);
    }
    throw new ApiError(405, "Use GET or POST here.", "method_not_allowed");
  }
  const f = isUuid(folderId) ? await getFolder(org.id, folderId) : null;
  if (!f) throw new ApiError(404, "Folder not found.", "not_found");
  if (r.method === "GET") return ok(json(f));
  if (r.method === "PATCH" || r.method === "PUT") {
    const name = nameOf(f.name), icon = iconOf(f.icon);
    const parentId = (await folderOf(org.id, body, "parentId"));
    const parent = parentId === undefined ? f.parentId : parentId;
    if (parent && (parent === f.id || descendantIds(all, f.id).has(parent))) throw new ApiError(400, "A folder cannot be moved inside itself.", "invalid");
    await db.update(folders).set({ name, icon, parentId: parent, updatedAt: new Date() }).where(eq(folders.id, f.id));
    await audit(c.user, "folder.updated", { orgId: org.id, entityType: "folders", entityId: f.id, detail: `${name}${tag(c)}` });
    revalidatePath("/", "layout");
    return ok(json((await getFolder(org.id, f.id))!));
  }
  if (r.method === "DELETE") {
    await deleteFolder(f);
    await audit(c.user, "folder.deleted", { orgId: org.id, entityType: "folders", entityId: f.id, detail: `${f.name} (contents moved up one level)${tag(c)}` });
    revalidatePath("/", "layout");
    return ok({ deleted: true, id: f.id });
  }
  throw new ApiError(405, "Use GET, PATCH or DELETE here.", "method_not_allowed");
}

// ---------- Router ----------

export async function handleApi(c: ApiCaller, r: ApiRequest): Promise<ApiResult> {
  const [a, b, kindOrSub, id, sub, subId, ...rest] = r.path;
  if (rest.length) throw new ApiError(404, "Not found.", "not_found");

  if (a === "me" && !b) {
    if (r.method !== "GET") throw new ApiError(405, "Use GET here.", "method_not_allowed");
    return ok({
      key: { id: c.key.id, name: c.key.name, prefix: c.key.prefix, scopes: c.key.scopes, organizations: c.key.orgIds ?? "all", expiresAt: iso(c.key.expiresAt) },
      user: { id: c.user.id, name: c.user.name, email: c.user.email, role: c.user.role },
    });
  }

  if (a === "expirations" && !b) {
    need(c, "read");
    const days = Math.min(3650, Math.max(0, Number(r.query.get("days") ?? 30) || 0));
    const rows = await upcomingExpirations(await orgsFor(c), days);
    return ok(page(rows.map((x) => ({ ...x, url: `${r.origin}/orgs/${x.orgId}/${x.kind}/${x.id}` })), r.query));
  }

  if (a === "organizations") {
    if (!b) {
      if (r.method === "GET") {
        need(c, "read");
        const orgs = await orgsFor(c);
        const q = (r.query.get("q") ?? "").trim().toLowerCase();
        return ok(page(orgs.filter((o) => !q || o.name.toLowerCase().includes(q)).map((o) => orgJson(o)), r.query));
      }
      if (r.method === "POST") {
        need(c, "write");
        if (c.key.orgIds) throw new ApiError(403, "A key limited to certain organizations cannot create organizations.", "forbidden");
        if (c.user.role !== "admin") throw new ApiError(403, "Only administrators can create organizations.", "forbidden");
        await writable();
        const body = (r.body ?? {}) as Record<string, unknown>;
        const name = typeof body.name === "string" ? body.name.trim() : "";
        if (!name || name.length > 200) throw new ApiError(400, "name is required (up to 200 characters).", "invalid");
        if (body.kind !== undefined && body.kind !== "customer" && body.kind !== "internal") throw new ApiError(400, 'kind must be "customer" or "internal".', "invalid");
        if (body.description !== undefined && body.description !== null && typeof body.description !== "string") throw new ApiError(400, "description must be a string.", "invalid");
        const [dupe] = await db.select({ id: organizations.id }).from(organizations).where(and(eq(organizations.name, name), isNull(organizations.ownerId))).limit(1);
        if (dupe && !bool(r.query, "allow_duplicate")) throw new ApiError(409, `An organization named "${name}" already exists (${dupe.id}).`, "conflict");
        const [org] = await db.insert(organizations).values({ name, kind: body.kind === "internal" ? "internal" : "customer", description: (body.description as string | undefined)?.trim() || null }).returning();
        await audit(c.user, "org.created", { orgId: org.id, detail: `${name}${tag(c)}` });
        revalidatePath("/", "layout");
        return ok(orgJson(org), 201);
      }
      throw new ApiError(405, "Use GET or POST here.", "method_not_allowed");
    }
    if (!kindOrSub) {
      if (r.method !== "GET") throw new ApiError(405, "Use GET here.", "method_not_allowed");
      need(c, "read");
      const org = await orgFor(c, b, "view");
      return ok({ ...orgJson(org, await permsFor(c.user, org)), counts: await countEntries(org.id) });
    }
    if (kindOrSub === "folders") { if (sub) throw new ApiError(404, "Not found.", "not_found"); return folderRoutes(c, r, b, id); }
    return entryRoutes(c, r, b, kindOrSub, id, sub, subId);
  }

  throw new ApiError(404, "Not found. See /api/v1/openapi.json for the endpoints.", "not_found");
}
