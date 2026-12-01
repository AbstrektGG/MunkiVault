import "server-only";
import { notFound } from "next/navigation";
import { and, eq, asc, gt, inArray, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, grants, groupMembers, organizations, roles } from "@/db/schema";
import { clientIp, requireUser, type User } from "./auth";
import { ALL_PERMS, isPerm, type Perm } from "./permissions";
import { isLicensed, READ_ONLY_MESSAGE } from "./licence";

// What an unlicensed install withholds: everything that changes stored content. Viewing and using
// secrets stay, so nobody is ever locked out of what they already keep here.
const WRITE_PERMS: readonly Perm[] = ["edit", "delete", "manage"];

export type Org = typeof organizations.$inferSelect;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

export { has } from "./permissions";

// The groups a user belongs to.
async function groupIdsOf(userId: string): Promise<string[]> {
  return (await db.select({ id: groupMembers.groupId }).from(groupMembers).where(eq(groupMembers.userId, userId))).map((r) => r.id);
}

// Effective permissions in each of the given organizations: the union of the user's own grant and
// their groups' grants. Administrators have every permission everywhere except other people's
// personal vaults, which only their owner can open.
export async function permsForOrgs(user: User, orgs: Pick<Org, "id" | "ownerId">[]): Promise<Record<string, Perm[]>> {
  const out: Record<string, Perm[]> = {};
  const shared = orgs.filter((o) => !o.ownerId);
  for (const o of orgs) if (o.ownerId === user.id) out[o.id] = [...ALL_PERMS];
  if (user.role === "admin") { for (const o of shared) out[o.id] = [...ALL_PERMS]; return readOnlyUnlessLicensed(out); }
  if (!shared.length) return readOnlyUnlessLicensed(out);
  const groupIds = await groupIdsOf(user.id);
  const who = groupIds.length ? or(eq(grants.userId, user.id), inArray(grants.groupId, groupIds)) : eq(grants.userId, user.id);
  const rows = await db.select({ orgId: grants.orgId, permissions: roles.permissions }).from(grants)
    .innerJoin(roles, eq(roles.id, grants.roleId))
    .where(and(who, inArray(grants.orgId, shared.map((o) => o.id))));
  for (const r of rows) {
    const set = new Set([...(out[r.orgId] ?? []), ...r.permissions.filter(isPerm)]);
    out[r.orgId] = ALL_PERMS.filter((p) => set.has(p));
  }
  // A role without "view" grants nothing.
  for (const id of Object.keys(out)) if (!out[id].includes("view")) delete out[id];
  return readOnlyUnlessLicensed(out);
}

// Applied to every answer above, so pages hide what cannot be done and every action refuses it.
async function readOnlyUnlessLicensed(out: Record<string, Perm[]>): Promise<Record<string, Perm[]>> {
  if (await isLicensed()) return out;
  for (const id of Object.keys(out)) out[id] = out[id].filter((p) => !WRITE_PERMS.includes(p));
  return out;
}

export async function permsFor(user: User, org: Pick<Org, "id" | "ownerId">): Promise<Perm[]> {
  return (await permsForOrgs(user, [org]))[org.id] ?? [];
}

const DENIED: Record<Perm, string> = {
  view: "You do not have access to this organization.",
  reveal: "You do not have permission to use secrets in this organization.",
  edit: "You do not have permission to create or edit entries in this organization.",
  delete: "You do not have permission to delete in this organization.",
  manage: "You do not have permission to manage access to this organization.",
};

// Every organization-scoped page and action goes through this. Responds 404 when the caller has no
// access at all, so that organization ids cannot be probed.
export async function requireOrg(orgId: string, need: Perm = "view") {
  const user = await requireUser();
  if (!isUuid(orgId)) notFound();
  const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1);
  if (!org) notFound();
  const perms = await permsFor(user, org);
  if (!perms.length) notFound();
  if (WRITE_PERMS.includes(need) && !(await isLicensed())) throw new Error(READ_ONLY_MESSAGE);
  if (!perms.includes(need)) throw new Error(DENIED[need]);
  return { user, org, perms };
}

export async function accessibleOrgs(user: User): Promise<Org[]> {
  const own = eq(organizations.ownerId, user.id);
  if (user.role === "admin") {
    return db.select().from(organizations).where(or(isNull(organizations.ownerId), own)).orderBy(asc(organizations.name));
  }
  const groupIds = await groupIdsOf(user.id);
  const who = groupIds.length ? or(eq(grants.userId, user.id), inArray(grants.groupId, groupIds)) : eq(grants.userId, user.id);
  const rows = await db.selectDistinct({ id: grants.orgId }).from(grants).where(who);
  const candidates = rows.length
    ? await db.select().from(organizations).where(or(and(isNull(organizations.ownerId), inArray(organizations.id, rows.map((r) => r.id))), own)).orderBy(asc(organizations.name))
    : await db.select().from(organizations).where(own);
  const perms = await permsForOrgs(user, candidates);
  return candidates.filter((o) => perms[o.id]);
}

export const isPersonal = (org: Pick<Org, "ownerId">) => Boolean(org.ownerId);

export async function audit(user: Pick<User, "id" | "email"> | null, action: string, opts: {
  orgId?: string | null; entityType?: string; entityId?: string; detail?: string; actor?: string;
  // Skip the entry if the same person did the same thing to the same item within this many minutes.
  dedupeMinutes?: number;
} = {}) {
  if (opts.dedupeMinutes && user && opts.entityId) {
    const since = new Date(Date.now() - opts.dedupeMinutes * 60_000);
    const [recent] = await db.select({ id: auditLog.id }).from(auditLog).where(and(
      eq(auditLog.userId, user.id), eq(auditLog.action, action), eq(auditLog.entityId, opts.entityId), gt(auditLog.createdAt, since))).limit(1);
    if (recent) return;
  }
  await db.insert(auditLog).values({
    userId: user?.id ?? null,
    actor: user?.email ?? opts.actor ?? null,
    orgId: opts.orgId ?? null,
    action,
    entityType: opts.entityType,
    entityId: opts.entityId,
    detail: opts.detail?.slice(0, 500),
    ip: await clientIp(),
  });
}
