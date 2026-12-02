import "server-only";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { breachChecks, credentials, items, organizations, revisions } from "@/db/schema";
import { decryptSecret } from "./crypto";
import { ITEM_TYPES } from "./entities";
import { checkPassword } from "./password-health";
import { healthSettings } from "./settings";
import { daysUntil } from "./format";

// Password fields of the additional entry types that the report also checks.
const ITEM_PASSWORD_FIELDS = Object.values(ITEM_TYPES).flatMap((t) => t.fields.filter((f) => f.kind === "secret" && /password/i.test(f.name)).map((f) => ({ type: t.type, field: f.name })));

export type HealthRow = {
  kind: "credentials" | "items"; id: string; orgId: string; orgName: string; name: string; field: string;
  weak?: string; reusedWith: string[]; ageDays: number | null; expired: boolean; bits: number;
  // Times the password appears in known breaches, when it has been checked since it last changed.
  breaches: number | null;
  // Unchanged for longer than Settings, Password health allows.
  old: boolean;
};

export type StoredPassword = { kind: "credentials" | "items"; id: string; orgId: string; name: string; field: string; cipher: string; expiresAt: string | null; createdAt: Date };

// Every stored password (encrypted) in the given organizations: credential passwords and the password fields of other entry types.
export async function collectPasswords(orgIds: string[]): Promise<StoredPassword[]> {
  if (!orgIds.length) return [];
  const [creds, its] = await Promise.all([
    db.select({ id: credentials.id, orgId: credentials.orgId, name: credentials.name, password: credentials.password, expiresAt: credentials.expiresAt, createdAt: credentials.createdAt })
      .from(credentials).where(inArray(credentials.orgId, orgIds)),
    db.select({ id: items.id, orgId: items.orgId, name: items.name, type: items.type, data: items.data, createdAt: items.createdAt })
      .from(items).where(and(inArray(items.orgId, orgIds), inArray(items.type, [...new Set(ITEM_PASSWORD_FIELDS.map((f) => f.type))]))),
  ]);
  return [
    ...creds.filter((c) => c.password).map((c) => ({ kind: "credentials" as const, id: c.id, orgId: c.orgId, name: c.name, field: "password", cipher: c.password!, expiresAt: c.expiresAt, createdAt: c.createdAt })),
    ...its.flatMap((i) => ITEM_PASSWORD_FIELDS.filter((f) => f.type === i.type && i.data[f.field]).map((f) => ({
      kind: "items" as const, id: i.id, orgId: i.orgId, name: i.name, field: f.field, cipher: String(i.data[f.field]), expiresAt: null, createdAt: i.createdAt,
    }))),
  ];
}

export const cipherHash = (cipher: string) => createHash("sha256").update(cipher).digest("hex");

// Builds the report for the given organizations. Passwords are decrypted in memory only; reuse is
// found by comparing keyed fingerprints made with a random key that lives for this one request.
export async function passwordHealth(orgIds: string[]): Promise<HealthRow[]> {
  if (!orgIds.length) return [];
  const [found, orgs, checks] = await Promise.all([
    collectPasswords(orgIds),
    db.select({ id: organizations.id, name: organizations.name, ownerId: organizations.ownerId }).from(organizations).where(inArray(organizations.id, orgIds)),
    db.select().from(breachChecks).where(inArray(breachChecks.orgId, orgIds)),
  ]);
  const rules = await healthSettings();
  const breach = new Map(checks.map((c) => [`${c.kind}:${c.entityId}:${c.field}`, c]));
  const orgName = new Map(orgs.map((o) => [o.id, o.ownerId ? "My vault" : o.name]));

  // When each password last changed, from version history.
  const changed = new Map<string, Date>();
  const ids = [...new Set(found.map((f) => f.id))];
  if (ids.length) {
    const revs = await db.select({ entityId: revisions.entityId, snapshot: revisions.snapshot, createdAt: revisions.createdAt }).from(revisions)
      .where(inArray(revisions.entityId, ids)).orderBy(asc(revisions.entityId), asc(revisions.version));
    const last = new Map<string, unknown>();
    for (const r of revs) for (const f of found.filter((x) => x.id === r.entityId)) {
      const key = `${f.id}:${f.field}`;
      const value = r.snapshot[f.field];
      if (!last.has(key) || last.get(key) !== value) changed.set(key, r.createdAt);
      last.set(key, value);
    }
  }

  const pepper = randomBytes(32);
  const prints = new Map<string, string[]>();
  const rows = found.map((f) => {
    let plain = "";
    try { plain = decryptSecret(f.cipher); } catch { /* unreadable: reported as weak below */ }
    const fp = createHmac("sha256", pepper).update(plain).digest("hex");
    prints.set(fp, [...(prints.get(fp) ?? []), `${f.kind}:${f.id}:${f.field}`]);
    const check = plain ? checkPassword(plain, rules.minLength) : { bits: 0, weak: true, reason: "Could not be decrypted" };
    const since = changed.get(`${f.id}:${f.field}`) ?? f.createdAt;
    return { f, fp, check, ageDays: Math.floor((Date.now() - since.getTime()) / 86_400_000) };
  });
  const label = new Map(found.map((f) => [`${f.kind}:${f.id}:${f.field}`, `${f.name} (${orgName.get(f.orgId)})`]));
  return rows.map(({ f, fp, check, ageDays }) => ({
    kind: f.kind, id: f.id, orgId: f.orgId, orgName: orgName.get(f.orgId) ?? "", name: f.name, field: f.field,
    weak: check.weak ? check.reason : undefined, bits: check.bits,
    reusedWith: (prints.get(fp) ?? []).filter((k) => k !== `${f.kind}:${f.id}:${f.field}`).map((k) => label.get(k)!),
    ageDays, old: rules.oldAfterDays !== null && ageDays > rules.oldAfterDays, expired: (daysUntil(f.expiresAt) ?? 1) < 0,
    breaches: ((c) => (c && c.cipherHash === cipherHash(f.cipher) ? c.count : null))(breach.get(`${f.kind}:${f.id}:${f.field}`)),
  }));
}

export const isOld = (r: HealthRow) => r.old;
