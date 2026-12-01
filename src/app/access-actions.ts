"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { grants, groupMembers, groups, roles, users } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { audit, isUuid, permsFor, requireOrg } from "@/lib/access";
import { ALL_PERMS, isPerm } from "@/lib/permissions";
import type { FormState } from "./actions";
import { blockInDemo, DEMO_REFUSAL, isDemo } from "@/lib/demo";

const str = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const fail = (err: unknown): FormState => ({ error: err instanceof Error ? err.message : "Something went wrong." });

// ---------- Grants (per organization) ----------

async function roleById(id: string) {
  if (!isUuid(id)) throw new Error("Choose a role.");
  const [role] = await db.select().from(roles).where(eq(roles.id, id)).limit(1);
  if (!role) throw new Error("That role no longer exists.");
  return role;
}

// Managers who are not administrators may only grant roles within their own permissions.
async function checkGrantable(orgId: string, roleId: string) {
  const { user, org, perms } = await requireOrg(orgId, "manage");
  if (org.ownerId) throw new Error("Personal vaults cannot be shared.");
  const role = await roleById(roleId);
  if (user.role !== "admin") {
    const missing = role.permissions.filter((p) => isPerm(p) && !perms.includes(p));
    if (missing.length) throw new Error(`You cannot grant "${role.name}" because it includes permissions you do not have yourself.`);
  }
  return { user, org, role };
}

export async function addGrantAction(orgId: string, _prev: FormState, form: FormData): Promise<FormState> {
  try {
    const { user, role } = await checkGrantable(orgId, str(form, "roleId"));
    const [kind, id] = str(form, "principal").split(":");
    if (!isUuid(id) || (kind !== "user" && kind !== "group")) return { error: "Choose a person or a group." };
    let label: string, shown: string;
    if (kind === "user") {
      const [u] = await db.select().from(users).where(eq(users.id, id)).limit(1);
      if (!u) return { error: "That person no longer exists." };
      if (u.id === user.id && user.role !== "admin") return { error: "You cannot change your own access." };
      label = u.email; shown = u.name;
      await db.insert(grants).values({ orgId, userId: id, roleId: role.id })
        .onConflictDoUpdate({ target: [grants.orgId, grants.userId], set: { roleId: role.id } });
    } else {
      const [g] = await db.select().from(groups).where(eq(groups.id, id)).limit(1);
      if (!g) return { error: "That group no longer exists." };
      label = `group ${g.name}`; shown = g.name;
      await db.insert(grants).values({ orgId, groupId: id, roleId: role.id })
        .onConflictDoUpdate({ target: [grants.orgId, grants.groupId], set: { roleId: role.id } });
    }
    await audit(user, "access.granted", { orgId, detail: `${label}: ${role.name}` });
    revalidatePath("/", "layout");
    return { ok: `${shown} now has ${role.name} access.` };
  } catch (err) { return fail(err); }
}

async function grantInOrg(orgId: string, grantId: string) {
  if (!isUuid(grantId)) throw new Error("Unknown grant.");
  const [g] = await db.select({ grant: grants, email: users.email, group: groups.name }).from(grants)
    .leftJoin(users, eq(users.id, grants.userId)).leftJoin(groups, eq(groups.id, grants.groupId))
    .where(and(eq(grants.id, grantId), eq(grants.orgId, orgId))).limit(1);
  if (!g) throw new Error("That access entry no longer exists.");
  return { ...g.grant, label: g.email ?? `group ${g.group}` };
}

export async function changeGrantAction(orgId: string, grantId: string, _prev: FormState, form: FormData): Promise<FormState> {
  try {
    const { user, role } = await checkGrantable(orgId, str(form, "roleId"));
    const g = await grantInOrg(orgId, grantId);
    if (g.userId === user.id && user.role !== "admin") return { error: "You cannot change your own access." };
    await db.update(grants).set({ roleId: role.id }).where(eq(grants.id, g.id));
    await audit(user, "access.changed", { orgId, detail: `${g.label}: ${role.name}` });
    revalidatePath("/", "layout");
    return { ok: "Saved." };
  } catch (err) { return fail(err); }
}

export async function removeGrantAction(orgId: string, grantId: string) {
  const { user, org } = await requireOrg(orgId, "manage");
  const g = await grantInOrg(orgId, grantId);
  if (g.userId === user.id && user.role !== "admin") throw new Error("You cannot remove your own access.");
  // A non-admin manager must hold every permission of the role being removed, as when granting it.
  if (user.role !== "admin") {
    const mine = await permsFor(user, org);
    const [role] = await db.select().from(roles).where(eq(roles.id, g.roleId)).limit(1);
    if (role?.permissions.some((p) => isPerm(p) && !mine.includes(p))) throw new Error("You cannot remove access greater than your own.");
  }
  await db.delete(grants).where(eq(grants.id, g.id));
  await audit(user, "access.removed", { orgId, detail: g.label });
  revalidatePath("/", "layout");
}

// ---------- Groups (administrators) ----------

export async function saveGroupAction(groupId: string | null, _prev: FormState, form: FormData): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  try {
    const admin = await requireAdmin();
    const name = str(form, "name"), description = str(form, "description") || null;
    if (!name || name.length > 100) return { error: "Enter a group name (up to 100 characters)." };
    const [clash] = await db.select({ id: groups.id }).from(groups).where(eq(groups.name, name)).limit(1);
    if (clash && clash.id !== groupId) return { error: "A group with that name already exists." };
    if (groupId) {
      await db.update(groups).set({ name, description }).where(eq(groups.id, groupId));
      await audit(admin, "group.updated", { detail: name });
    } else {
      await db.insert(groups).values({ name, description });
      await audit(admin, "group.created", { detail: name });
    }
    revalidatePath("/admin/groups");
    return { ok: groupId ? "Saved." : `Created ${name}.` };
  } catch (err) { return fail(err); }
}

export async function deleteGroupAction(groupId: string) {
  blockInDemo(); // The shared demo must not allow this (lib/demo.ts).
  const admin = await requireAdmin();
  if (!isUuid(groupId)) return;
  const [g] = await db.delete(groups).where(eq(groups.id, groupId)).returning();
  if (g) await audit(admin, "group.deleted", { detail: `${g.name} (its access grants were removed)` });
  revalidatePath("/", "layout");
  redirect("/admin/groups");
}

export async function setGroupMembersAction(groupId: string, _prev: FormState, form: FormData): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  try {
    const admin = await requireAdmin();
    if (!isUuid(groupId)) return { error: "Unknown group." };
    const [g] = await db.select().from(groups).where(eq(groups.id, groupId)).limit(1);
    if (!g) return { error: "That group no longer exists." };
    const wanted = [...new Set(form.getAll("userIds").map(String).filter(isUuid))];
    const valid = wanted.length ? (await db.select({ id: users.id }).from(users).where(inArray(users.id, wanted))).map((u) => u.id) : [];
    const before = (await db.select({ id: groupMembers.userId }).from(groupMembers).where(eq(groupMembers.groupId, groupId))).map((r) => r.id);
    const added = valid.filter((id) => !before.includes(id)), removed = before.filter((id) => !valid.includes(id));
    await db.transaction(async (tx) => {
      if (removed.length) await tx.delete(groupMembers).where(and(eq(groupMembers.groupId, groupId), inArray(groupMembers.userId, removed)));
      if (added.length) await tx.insert(groupMembers).values(added.map((userId) => ({ groupId, userId })));
    });
    if (added.length || removed.length) await audit(admin, "group.members_changed", { detail: `${g.name}: ${added.length} added, ${removed.length} removed` });
    revalidatePath("/", "layout");
    return { ok: `${valid.length} member${valid.length === 1 ? "" : "s"} saved.` };
  } catch (err) { return fail(err); }
}

// ---------- Roles (administrators) ----------

export async function saveRoleAction(roleId: string | null, _prev: FormState, form: FormData): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  try {
    const admin = await requireAdmin();
    const name = str(form, "name"), description = str(form, "description") || null;
    const permissions = ALL_PERMS.filter((p) => form.getAll("permissions").map(String).includes(p));
    if (!name || name.length > 60) return { error: "Enter a role name (up to 60 characters)." };
    if (!permissions.includes("view")) return { error: "Every role needs View entries; without it the role grants nothing." };
    const [clash] = await db.select({ id: roles.id }).from(roles).where(eq(roles.name, name)).limit(1);
    if (clash && clash.id !== roleId) return { error: "A role with that name already exists." };
    if (roleId) {
      const role = await roleById(roleId);
      if (role.builtIn) return { error: "Built-in roles cannot be changed. Create a new role instead." };
      await db.update(roles).set({ name, description, permissions }).where(eq(roles.id, roleId));
      await audit(admin, "role.updated", { detail: `${name}: ${permissions.join(", ")}` });
    } else {
      await db.insert(roles).values({ name, description, permissions });
      await audit(admin, "role.created", { detail: `${name}: ${permissions.join(", ")}` });
    }
    revalidatePath("/admin/roles");
    return { ok: roleId ? "Saved." : `Created ${name}.` };
  } catch (err) { return fail(err); }
}

export async function deleteRoleAction(roleId: string) {
  blockInDemo(); // The shared demo must not allow this (lib/demo.ts).
  const admin = await requireAdmin();
  const role = await roleById(roleId);
  if (role.builtIn) throw new Error("Built-in roles cannot be deleted.");
  const inUse = await db.$count(grants, eq(grants.roleId, roleId));
  if (inUse) throw new Error(`"${role.name}" is still granted in ${inUse} place${inUse === 1 ? "" : "s"}. Change those first.`);
  await db.delete(roles).where(eq(roles.id, roleId));
  await audit(admin, "role.deleted", { detail: role.name });
  revalidatePath("/admin/roles");
}
