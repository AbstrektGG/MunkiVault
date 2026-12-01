import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import type { User } from "./auth";
import { accessibleOrgs, permsForOrgs } from "./access";
import type { Perm } from "./permissions";

// Shared organizations the user can see, with their permissions (personal vaults are left out).
export async function sharedOrgsWithPerms(user: User) {
  const orgs = (await accessibleOrgs(user)).filter((o) => !o.ownerId);
  const perms = await permsForOrgs(user, orgs);
  return orgs.map((o) => ({ ...o, perms: perms[o.id] ?? ([] as Perm[]) })).filter((o) => o.perms.length);
}

export const activeUsers = () => db.select({ id: users.id, name: users.name }).from(users).where(eq(users.disabled, false)).orderBy(asc(users.name));
