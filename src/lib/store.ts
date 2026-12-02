import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { assets, certificates, credentials, documents, items, otps, revisions, users } from "@/db/schema";
import { encryptSecret, canonicalOtp, parseOtp } from "./crypto";
import { defFor, isItemType, type FieldDef, type Kind } from "./entities";
import { isUuid } from "./access";
import { forgetEntry } from "./extras";

// The entry tables share the columns in `entry()`; everything else is driven by the field definitions.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TABLES: Record<Kind, any> = { assets, credentials, certificates, documents, otp: otps, items };

// "items" rows keep their fields in a JSON column; flatten them so every entry looks the same to callers.
function fromRow(kind: Kind, row: Record<string, unknown>): Entry {
  if (kind !== "items") return row as Entry;
  const { data, ...rest } = row as { data?: Record<string, unknown> };
  return { ...(data ?? {}), ...rest } as Entry;
}

// Column values to write for an entry of this kind (and item type).
function toColumns(kind: Kind, type: unknown, values: Values): Record<string, unknown> {
  if (kind !== "items") return values;
  const def = defFor(kind, type);
  const { name, ...data } = values;
  const expiry = def.fields.filter((f) => f.expiry && data[f.name]).map((f) => String(data[f.name])).sort()[0] ?? null;
  // Searchable text: every non-secret text field, never ciphertext.
  const searchText = def.fields.filter((f) => f.kind !== "secret" && f.name !== "name" && data[f.name] !== null && data[f.name] !== undefined)
    .map((f) => String(data[f.name])).join("\n").slice(0, 20_000) || null;
  return { name, data, expiresAt: expiry, searchText };
}

export type Entry = { id: string; orgId: string; name: string; version: number; createdAt: Date; updatedAt: Date; updatedBy: string | null } & Record<string, unknown>;
export type Values = Record<string, string | number | null>;

export async function listEntries(kind: Kind, orgId: string): Promise<Entry[]> {
  const t = TABLES[kind];
  return ((await db.select().from(t).where(eq(t.orgId, orgId)).orderBy(asc(t.name))) as Record<string, unknown>[]).map((r) => fromRow(kind, r));
}

export async function getEntry(kind: Kind, orgId: string, id: string): Promise<Entry | null> {
  if (!isUuid(id)) return null;
  const t = TABLES[kind];
  const [row] = await db.select().from(t).where(and(eq(t.id, id), eq(t.orgId, orgId))).limit(1);
  return row ? fromRow(kind, row) : null;
}

export function snapshotOf(kind: Kind, row: Record<string, unknown>): Values {
  const out: Values = {};
  for (const f of defFor(kind, row.type).fields) out[f.name] = (row[f.name] as string | number | null) ?? null;
  return out;
}

const MAX = { text: 500, textarea: 20_000, markdown: 500_000, code: 200_000, secret: 10_000, multilineSecret: 200_000 };

async function parseField(f: FieldDef, raw: string, orgId: string): Promise<string | number | null> {
  // Browsers submit textarea line breaks as CRLF; store LF so unchanged text never looks edited.
  const text = f.kind === "secret" && !f.multiline ? raw : raw.replace(/\r\n?/g, "\n");
  const value = f.kind === "markdown" || f.kind === "code" || f.kind === "secret" ? (text.trim() ? text : "") : text.trim();
  if (value === "") return null;
  switch (f.kind) {
    case "number": {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 0 || n > 65535) throw new Error(`${f.label} must be a number between 0 and 65535.`);
      return n;
    }
    case "date":
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) throw new Error(`${f.label} is not a valid date.`);
      return value;
    case "select":
      // OTP code length and period are offered as common choices, but any valid value is accepted.
      if (f.name === "digits" || f.name === "period") {
        const n = Number(value), [lo, hi] = f.name === "digits" ? [6, 8] : [10, 300];
        if (!Number.isInteger(n) || n < lo || n > hi) throw new Error(`${f.label} must be between ${lo} and ${hi}.`);
        return n;
      }
      if (!f.options?.some(([v]) => v === value)) throw new Error(`${f.label} has an unknown value.`);
      return value;
    case "asset": {
      const [row] = isUuid(value)
        ? await db.select({ id: assets.id }).from(assets).where(and(eq(assets.id, value), eq(assets.orgId, orgId))).limit(1)
        : [];
      if (!row) throw new Error("The linked system does not exist in this organization.");
      return value;
    }
    case "secret":
      if (value.length > (f.multiline ? MAX.multilineSecret : MAX.secret)) throw new Error(`${f.label} is too long.`);
      return encryptSecret(f.name === "totp" ? canonicalOtp(value) : value);
    default:
      if (value.length > MAX[f.kind]) throw new Error(`${f.label} is too long.`);
      return value;
  }
}

// Parses submitted form data into column values. For secrets, an empty value keeps what is stored
// unless the matching "clear_<name>" box is ticked.
export async function parseForm(kind: Kind, orgId: string, input: FormData, existing: Entry | null, type?: string): Promise<Values> {
  let form = input;
  if (kind === "otp" && /^otpauth:/i.test(String(input.get("totp") ?? "").trim())) {
    // A pasted otpauth:// link carries its own settings; they replace whatever the selects say.
    const cfg = parseOtp(String(input.get("totp")));
    form = new FormData();
    for (const [k, v] of input.entries()) form.append(k, v);
    form.set("algorithm", cfg.algorithm); form.set("digits", String(cfg.digits)); form.set("period", String(cfg.period));
    if (!String(form.get("issuer") ?? "").trim() && cfg.issuer) form.set("issuer", cfg.issuer);
    if (!String(form.get("account") ?? "").trim() && cfg.account) form.set("account", cfg.account);
  }
  const out: Values = {};
  if (kind === "items" && !isItemType(existing?.type ?? type)) throw new Error("Unknown entry type.");
  for (const f of defFor(kind, existing?.type ?? type).fields) {
    const raw = String(form.get(f.name) ?? "");
    let value = await parseField(f, raw, orgId);
    if (f.kind === "secret" && value === null) {
      value = form.get(`clear_${f.name}`) ? null : ((existing?.[f.name] as string | null) ?? null);
    }
    if (f.required && value === null) throw new Error(`${f.label} is required.`);
    out[f.name] = value;
  }
  if (kind === "assets") {
    if (out.credentialSource === "user" && !out.userVaultKey) throw new Error("Enter the credential name each user keeps in their personal vault.");
    if (out.credentialSource !== "user") out.userVaultKey = null;
    // A username and password belong on the system only while it is set to keep its own.
    if (out.credentialSource !== "custom") { out.username = null; out.password = null; }
    else if (!out.username && !out.password) throw new Error("Enter the username and password for this system, or choose another option under Credentials.");
  }
  return out;
}

type Action = "create" | "update" | "restore" | "delete";

async function writeRevision(tx: Pick<typeof db, "insert">, kind: Kind, orgId: string, entityId: string, version: number, action: Action, snapshot: Values, userId: string) {
  await tx.insert(revisions).values({ orgId, entityType: kind, entityId, version, action, snapshot, userId });
}

export async function createEntry(kind: Kind, orgId: string, values: Values, userId: string, folderId: string | null = null, type?: string): Promise<string> {
  const t = TABLES[kind];
  return db.transaction(async (tx) => {
    const extra = kind === "items" ? { type } : {};
    const [row] = await tx.insert(t).values({ ...toColumns(kind, type, values), ...extra, orgId, folderId, updatedBy: userId }).returning({ id: t.id });
    await writeRevision(tx, kind, orgId, row.id, 1, "create", values, userId);
    return row.id as string;
  });
}

export async function updateEntry(kind: Kind, existing: Entry, values: Values, userId: string, action: Action = "update"): Promise<boolean> {
  const before = snapshotOf(kind, existing);
  if (Object.keys(values).every((k) => before[k] === values[k])) return false;
  const t = TABLES[kind];
  const version = existing.version + 1;
  await db.transaction(async (tx) => {
    await tx.update(t).set({ ...toColumns(kind, existing.type, values), version, updatedAt: new Date(), updatedBy: userId }).where(eq(t.id, existing.id));
    await writeRevision(tx, kind, existing.orgId, existing.id, version, action, values, userId);
  });
  return true;
}

export async function deleteEntry(kind: Kind, existing: Entry, userId: string) {
  const t = TABLES[kind];
  await db.transaction(async (tx) => {
    await writeRevision(tx, kind, existing.orgId, existing.id, existing.version + 1, "delete", snapshotOf(kind, existing), userId);
    await tx.delete(t).where(eq(t.id, existing.id));
  });
  await forgetEntry(kind, existing.id);
}

export async function listRevisions(kind: Kind, orgId: string, entityId: string) {
  return db.select({
    id: revisions.id, version: revisions.version, action: revisions.action, snapshot: revisions.snapshot,
    createdAt: revisions.createdAt, userName: users.name,
  }).from(revisions).leftJoin(users, eq(users.id, revisions.userId))
    .where(and(eq(revisions.entityType, kind), eq(revisions.entityId, entityId), eq(revisions.orgId, orgId)))
    .orderBy(desc(revisions.version));
}

export async function restoreRevision(kind: Kind, existing: Entry, version: number, userId: string): Promise<boolean> {
  const [rev] = await db.select().from(revisions).where(and(
    eq(revisions.entityType, kind), eq(revisions.entityId, existing.id), eq(revisions.version, version))).limit(1);
  if (!rev) throw new Error("That version no longer exists.");
  const values: Values = {};
  for (const f of defFor(kind, existing.type).fields) values[f.name] = (rev.snapshot[f.name] as string | number | null) ?? null;
  // A linked system may have been deleted since the snapshot was taken.
  if (values.assetId) {
    const [a] = await db.select({ id: assets.id }).from(assets)
      .where(and(eq(assets.id, String(values.assetId)), eq(assets.orgId, existing.orgId))).limit(1);
    if (!a) values.assetId = null;
  }
  return updateEntry(kind, existing, values, userId, "restore");
}

export async function countEntries(orgId: string): Promise<Record<Kind, number>> {
  const counts = await Promise.all((Object.keys(TABLES) as Kind[]).map(async (kind) => {
    const t = TABLES[kind];
    return [kind, await db.$count(t, eq(t.orgId, orgId))] as const;
  }));
  return Object.fromEntries(counts) as Record<Kind, number>;
}

export async function linkedEntries(kind: "credentials" | "certificates", orgId: string, assetId: string): Promise<Entry[]> {
  const t = TABLES[kind];
  return (await db.select().from(t).where(and(eq(t.orgId, orgId), eq(t.assetId, assetId))).orderBy(asc(t.name))) as Entry[];
}
