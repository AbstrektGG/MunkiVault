"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { folders, organizations, users } from "@/db/schema";
import {
  clearLoginFailures, clientIp, createSession, destroySession, destroyUserSessions, hasAnyUser, loginBlocked,
  passwordProblem, recordLoginFailure, requireAdmin, requireUser,
} from "@/lib/auth";
import { audit, has, isUuid, requireOrg } from "@/lib/access";
import { isLicensed, READ_ONLY_MESSAGE } from "@/lib/licence";
import { decryptSecret, hashPassword, otpCode, verifyPassword, type OtpAlgorithm } from "@/lib/crypto";
import { ENTITIES, isKind, type Kind, canLinkCredentials } from "@/lib/entities";
import { createEntry, deleteEntry, getEntry, parseForm, restoreRevision, updateEntry } from "@/lib/store";
import { fetchCertificate, type FetchedCert } from "@/lib/certs";
import { deleteFolder, descendantIds, getFolder, listFolders, loadTree, moveEntry, resolveFolder, type OrgTree } from "@/lib/folders";
import { FOLDER_ICONS, DEFAULT_PORTS, defFor, isItemType } from "@/lib/entities";
import { appendItemLink, appendLink, resolveCredential, setItemCredentials, setLinkedCredentials } from "@/lib/credentials";
import { snapshotOf } from "@/lib/store";
import { forgetOrgFiles, isFavourite } from "@/lib/extras";
import { adminReset2fa, startChallenge } from "./twofactor-actions";
import { withBase } from "@/lib/base-path";
import { blockInDemo, DEMO_REFUSAL, demoUser, isDemo, startDemoClock } from "@/lib/demo";

export type FormState = { error?: string; ok?: string } | null;

const str = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const message = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong.");
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function kindOrThrow(kind: string): Kind {
  if (!isKind(kind)) throw new Error("Unknown entry type.");
  return kind;
}

// ---------- Authentication ----------

export async function setupAction(_prev: FormState, form: FormData): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  if (await hasAnyUser()) redirect("/login");
  const email = str(form, "email").toLowerCase();
  const name = str(form, "name");
  const password = String(form.get("password") ?? "");
  if (!name || !EMAIL.test(email)) return { error: "Enter your name and a valid email address." };
  const problem = passwordProblem(password);
  if (problem) return { error: problem };
  const passwordHash = await hashPassword(password);
  // The guard is repeated inside the insert so two concurrent setups cannot both create an admin.
  const created = await db.execute<{ id: string }>(sql`
    insert into users (email, name, password_hash, role)
    select ${email}, ${name}, ${passwordHash}, 'admin' where not exists (select 1 from users)
    returning id`);
  const id = created[0]?.id;
  if (!id) redirect("/login");
  await audit({ id, email }, "user.setup");
  await createSession(id);
  redirect("/");
}

// The demo's only way in: one click, as the shared demo administrator (lib/demo.ts).
export async function demoLoginAction() {
  if (!isDemo()) redirect("/login");
  const user = await demoUser();
  await createSession(user.id);
  await startDemoClock(true);
  redirect("/");
}

export async function loginAction(_prev: FormState, form: FormData): Promise<FormState> {
  const email = str(form, "email").toLowerCase();
  const password = String(form.get("password") ?? "");
  const key = `${email}|${(await clientIp()) ?? ""}`;
  if (loginBlocked(key)) return { error: "Too many failed attempts. Try again in 15 minutes." };
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  // Always run a hash comparison so response time does not reveal whether the account exists.
  const ok = await verifyPassword(password, user?.passwordHash ?? "scrypt$32768$8$3$AAAAAAAAAAAAAAAAAAAAAA==$AA==");
  if (!user || !ok || user.disabled) {
    recordLoginFailure(key);
    await audit(user ?? null, "login.failed", { actor: email });
    return { error: "Incorrect email or password." };
  }
  clearLoginFailures(key);
  if (user.totpEnabled) {
    await startChallenge(user.id);
    redirect("/login/verify");
  }
  await createSession(user.id);
  await audit(user, "login");
  redirect("/");
}

export async function logoutAction() {
  const user = await requireUser();
  await audit(user, "logout");
  await destroySession();
  redirect("/login");
}

export async function changePasswordAction(_prev: FormState, form: FormData): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  const user = await requireUser();
  const next = String(form.get("next") ?? "");
  if (user.passwordHash && !(await verifyPassword(String(form.get("current") ?? ""), user.passwordHash))) {
    return { error: "Your current password is incorrect." };
  }
  const problem = passwordProblem(next);
  if (problem) return { error: problem };
  if (next !== String(form.get("confirm") ?? "")) return { error: "The new passwords do not match." };
  await db.update(users).set({ passwordHash: await hashPassword(next) }).where(eq(users.id, user.id));
  await destroyUserSessions(user.id);
  await createSession(user.id);
  await audit(user, "user.password_changed");
  return { ok: "Password updated. Other sessions were signed out." };
}

// ---------- Organizations ----------

export async function saveOrgAction(orgId: string | null, _prev: FormState, form: FormData): Promise<FormState> {
  const name = str(form, "name");
  const kind = str(form, "kind") === "internal" ? "internal" : "customer";
  const description = str(form, "description") || null;
  if (!name || name.length > 200) return { error: "Enter a name (up to 200 characters)." };
  let id = orgId;
  if (orgId) {
    const { user, org } = await requireOrg(orgId, "manage");
    if (org.ownerId) return { error: "Personal vaults cannot be renamed." };
    await db.update(organizations).set({ name, kind, description, updatedAt: new Date() }).where(eq(organizations.id, orgId));
    await audit(user, "org.updated", { orgId, detail: name });
    revalidatePath("/", "layout");
  } else {
    const user = await requireAdmin();
    if (!(await isLicensed())) return { error: READ_ONLY_MESSAGE };
    const [row] = await db.insert(organizations).values({ name, kind, description }).returning({ id: organizations.id });
    id = row.id;
    await audit(user, "org.created", { orgId: id, detail: name });
    revalidatePath("/", "layout");
  }
  redirect(`/orgs/${id}`);
}

export async function deleteOrgAction(orgId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireAdmin();
  const { org } = await requireOrg(orgId, "manage");
  if (org.ownerId) return { error: "Personal vaults cannot be deleted." };
  if (str(form, "confirm") !== org.name) return { error: "Type the organization name exactly to confirm." };
  await forgetOrgFiles(orgId);
  await db.delete(organizations).where(eq(organizations.id, orgId));
  await audit(user, "org.deleted", { detail: org.name });
  revalidatePath("/", "layout");
  redirect("/orgs");
}

// ---------- Vault entries ----------

export async function saveEntryAction(kindRaw: string, orgId: string, id: string | null, _prev: FormState, form: FormData): Promise<FormState> {
  const kind = kindOrThrow(kindRaw);
  let target: string;
  let dest: string | null = null;
  try {
    const { user } = await requireOrg(orgId, "edit");
    if (id) {
      const existing = await getEntry(kind, orgId, id);
      if (!existing) return { error: "This entry no longer exists." };
      if (Number(form.get("version")) !== existing.version) {
        return { error: "Someone else saved this entry while you were editing. Reload to see their changes." };
      }
      const values = await parseForm(kind, orgId, form, existing);
      const folderId = await resolveFolder(orgId, form.get("folderId"));
      const split = kind === "assets" ? await splitOffCredential(user, orgId, form, values, folderId) : null;
      if (await updateEntry(kind, existing, values, user.id)) {
        await audit(user, `${kind}.updated`, { orgId, entityType: kind, entityId: id, detail: String(values.name) });
      }
      // Where an entry lives is not part of its content, so moving it does not create a version.
      if (folderId !== ((existing.folderId as string | null) ?? null)) {
        await moveEntry(kind, id, folderId);
        await audit(user, `${kind}.moved`, { orgId, entityType: kind, entityId: id, detail: String(values.name) });
      }
      if (kind === "assets") await saveLinks(user, orgId, id, String(values.name), split ?? (values.credentialSource === "linked" ? form.getAll("credentialIds").map(String) : []));
      if (kind === "items" && canLinkCredentials(kind, existing.type as string | null)) await saveItemLinks(user, orgId, id, String(values.name), form.getAll("credentialIds").map(String));
      target = id;
    } else {
      const type = kind === "items" ? str(form, "type") : undefined;
      const values = await parseForm(kind, orgId, form, null, type);
      const folderId = await resolveFolder(orgId, form.get("folderId"));
      const split = kind === "assets" ? await splitOffCredential(user, orgId, form, values, folderId) : null;
      target = await createEntry(kind, orgId, values, user.id, folderId, type);
      if (kind === "assets" && values.credentialSource === "linked") {
        await saveLinks(user, orgId, target, String(values.name), split ?? form.getAll("credentialIds").map(String));
      }
      if (kind === "items" && canLinkCredentials(kind, type)) await saveItemLinks(user, orgId, target, String(values.name), form.getAll("credentialIds").map(String));
      // "New credential" started from a device links the new credential to that device.
      const linkTo = str(form, "linkTo");
      if (kind === "credentials" && linkTo) {
        const device = await getEntry("assets", orgId, linkTo);
        if (device) {
          await appendLink(device.id, target);
          if (device.credentialSource !== "linked") {
            await updateEntry("assets", device, { ...snapshotOf("assets", device), credentialSource: "linked", userVaultKey: null }, user.id);
          }
          await audit(user, "assets.credentials_linked", { orgId, entityType: "assets", entityId: device.id, detail: `${device.name}: ${values.name}` });
          dest = `/orgs/${orgId}/assets/${device.id}`;
        } else {
          const login = await getEntry("items", orgId, linkTo);
          if (login && canLinkCredentials("items", login.type as string | null)) {
            await appendItemLink(login.id, target);
            await audit(user, "items.credentials_linked", { orgId, entityType: "items", entityId: login.id, detail: `${login.name}: ${values.name}` });
            dest = `/orgs/${orgId}/items/${login.id}`;
          }
        }
      }
      await audit(user, `${kind}.created`, { orgId, entityType: kind, entityId: target, detail: String(values.name) });
    }
  } catch (err) {
    if (isRedirect(err)) throw err;
    return { error: message(err) };
  }
  redirect(dest ?? `/orgs/${orgId}/${kind}/${target}`);
}

// A username and password typed on a system, which its editor chose to keep as a credential entry of
// their own ("Save these credentials as a separate entry?" in the form). Creates that credential in the
// same folder, and turns the system's values into a link to it. Returns the ids to link, or null when
// the credentials stay on the system.
async function splitOffCredential(user: { id: string; email: string }, orgId: string, form: FormData, values: Record<string, unknown>, folderId: string | null): Promise<string[] | null> {
  if (values.credentialSource !== "custom" || form.get("saveAsCredential") !== "1") return null;
  const name = str(form, "credentialName");
  if (!name || name.length > 200) throw new Error("Enter a name for the new credential (up to 200 characters).");
  const cred = new FormData();
  cred.set("name", name);
  cred.set("username", str(form, "username"));
  cred.set("password", String(form.get("password") ?? ""));
  if (!cred.get("password") && !cred.get("username")) throw new Error("Enter the username and password to save as a credential.");
  const credValues = await parseForm("credentials", orgId, cred, null);
  const credId = await createEntry("credentials", orgId, credValues, user.id, folderId);
  await audit(user, "credentials.created", { orgId, entityType: "credentials", entityId: credId, detail: `${name} (from ${String(values.name)})` });
  values.credentialSource = "linked";
  values.username = null;
  values.password = null;
  return [credId];
}

async function saveLinks(user: { id: string; email: string }, orgId: string, assetId: string, name: string, ids: string[]) {
  if (await setLinkedCredentials({ id: assetId, orgId }, ids)) {
    await audit(user, "assets.credentials_linked", { orgId, entityType: "assets", entityId: assetId, detail: `${name}: ${ids.length} linked` });
  }
}

async function saveItemLinks(user: { id: string; email: string }, orgId: string, itemId: string, name: string, ids: string[]) {
  if (await setItemCredentials({ id: itemId, orgId }, ids)) {
    await audit(user, "items.credentials_linked", { orgId, entityType: "items", entityId: itemId, detail: `${name}: ${ids.length} linked` });
  }
}

// redirect() and notFound() signal through thrown errors that must not be swallowed.
function isRedirect(err: unknown) {
  const digest = (err as { digest?: unknown })?.digest;
  return typeof digest === "string" && (digest.startsWith("NEXT_REDIRECT") || digest.includes("NOT_FOUND") || digest.startsWith("NEXT_HTTP_ERROR"));
}

export async function deleteEntryAction(kindRaw: string, orgId: string, id: string) {
  const kind = kindOrThrow(kindRaw);
  const { user } = await requireOrg(orgId, "delete");
  const existing = await getEntry(kind, orgId, id);
  if (existing) {
    await deleteEntry(kind, existing, user.id);
    await audit(user, `${kind}.deleted`, { orgId, entityType: kind, entityId: id, detail: `${existing.name} (moved to the recycle bin)` });
    if (existing.folderId) redirect(`/orgs/${orgId}/folders/${existing.folderId}`);
  }
  redirect(`/orgs/${orgId}/${kind}`);
}

export async function restoreAction(kindRaw: string, orgId: string, id: string, version: number) {
  const kind = kindOrThrow(kindRaw);
  const { user } = await requireOrg(orgId, "edit");
  const existing = await getEntry(kind, orgId, id);
  if (!existing) redirect(`/orgs/${orgId}/${kind}`);
  if (await restoreRevision(kind, existing, version, user.id)) {
    await audit(user, `${kind}.restored`, { orgId, entityType: kind, entityId: id, detail: `${existing.name}: version ${version}` });
  }
  redirect(`/orgs/${orgId}/${kind}/${id}`);
}

export type EntryInfo = {
  credentialName?: string; source: "direct" | "linked" | "user" | "none"; problem?: string;
  username?: string; hasPassword: boolean; hasTotp: boolean; canReveal: boolean;
  hostname?: string; connect?: { protocol: string; href: string };
  // Item entries: their secret fields, and plain fields worth a "Copy" action.
  secrets?: { name: string; label: string; multiline?: boolean }[];
  copies?: { label: string; value: string }[];
  favourite?: boolean;
};

// What the right-click menu and the item header can offer. Contains no secrets.
export async function entryInfoAction(orgId: string, kindRaw: string, id: string): Promise<EntryInfo | { error: string }> {
  try {
    const kind = kindOrThrow(kindRaw);
    const { user, perms } = await requireOrg(orgId);
    const canReveal = has(perms, "reveal");
    const entry = await getEntry(kind, orgId, id);
    if (!entry) return { error: "This item no longer exists." };
    const favourite = await isFavourite(user.id, kind, id);
    if (kind === "items") {
      const fields = defFor(kind, entry.type).fields;
      // A Web login with linked credentials: its default one stands in for its own username and password.
      const r = await resolveCredential(user, kind, entry);
      if (r.credential) {
        return { favourite,
          source: "linked", credentialName: r.credential.name, canReveal,
          username: r.credential.username ?? undefined, hasPassword: Boolean(r.credential.password), hasTotp: Boolean(r.credential.totp),
          secrets: fields.filter((f) => f.kind === "secret" && f.name !== "password" && entry[f.name]).map((f) => ({ name: f.name, label: f.label, multiline: f.multiline })),
          copies: fields.filter((f) => f.copy && f.name !== "username" && entry[f.name]).map((f) => ({ label: f.label, value: String(entry[f.name]) })),
        };
      }
      return { favourite,
        source: "direct", hasPassword: false, hasTotp: false, canReveal,
        username: (entry.username as string | null) ?? undefined,
        secrets: fields.filter((f) => f.kind === "secret" && entry[f.name]).map((f) => ({ name: f.name, label: f.label, multiline: f.multiline })),
        copies: fields.filter((f) => f.copy && f.name !== "username" && entry[f.name]).map((f) => ({ label: f.label, value: String(entry[f.name]) })),
      };
    }
    const r = await resolveCredential(user, kind, entry);
    const info: EntryInfo = { favourite,
      source: r.source, problem: r.problem, credentialName: r.credential?.name,
      username: r.credential?.username ?? undefined, hasPassword: Boolean(r.credential?.password), hasTotp: Boolean(r.credential?.totp),
      // A personal vault credential is the user's own; shared credentials need editor access to reveal.
      canReveal: r.source === "user" || canReveal,
    };
    if (kind === "assets") {
      const host = String(entry.hostname || entry.ipAddress || "");
      const protocol = String(entry.protocol ?? "none");
      info.hostname = host || undefined;
      if (host && protocol !== "none") {
        const port = Number(entry.port) || DEFAULT_PORTS[protocol];
        info.connect = { protocol, href: protocol === "rdp" ? withBase(`/orgs/${orgId}/assets/${id}/rdp`) : `${protocol}://${host}${port === DEFAULT_PORTS[protocol] ? "" : `:${port}`}` };
      }
    }
    return info;
  } catch (err) {
    if (isRedirect(err)) throw err;
    return { error: message(err) };
  }
}

export type RevealResult = { value?: string; next?: string; remaining?: number; period?: number; digits?: number; error?: string };

export async function revealForEntryAction(orgId: string, kindRaw: string, id: string, field: string, purpose: "view" | "copy" = "view"): Promise<RevealResult> {
  try {
    const kind = kindOrThrow(kindRaw);
    const { user, perms } = await requireOrg(orgId);
    const entry = await getEntry(kind, orgId, id);
    if (!entry) return { error: "This item no longer exists." };
    // A Web login's password and code come from its default linked credential, when it has one.
    const viaLink = kind === "items" && (field === "password" || field === "totp") && (await resolveCredential(user, kind, entry)).credential;
    if (kind === "items" && !viaLink) {
      const f = isItemType(entry.type) ? defFor(kind, entry.type).fields.find((x) => x.name === field && x.kind === "secret") : undefined;
      if (!f) return { error: "That field is not a secret of this entry." };
      if (!has(perms, "reveal")) return { error: "You do not have permission to use secrets in this organization." };
      if (!entry[field]) return { error: `No ${f.label.toLowerCase()} is stored.` };
      await audit(user, `items.${purpose === "copy" ? "copied" : "revealed"}`, { orgId, entityType: kind, entityId: id, detail: `${entry.name}: ${f.label}` });
      return { value: decryptSecret(String(entry[field])) };
    }
    if (field !== "password" && field !== "totp") return { error: "Unknown field." };
    const r = await resolveCredential(user, kind, entry);
    if (!r.credential) return { error: r.problem ?? "No credential is available." };
    // Personal vault credentials are the user's own; shared secrets need the "Use secrets" permission.
    if (r.source !== "user" && !has(perms, "reveal")) {
      return { error: "You do not have permission to use secrets in this organization." };
    }
    const stored = field === "password" ? r.credential.password : r.credential.totp;
    if (!stored) return { error: field === "password" ? "No password is stored." : "No one-time code is set up." };
    const plain = decryptSecret(stored);
    const device = kind === "assets" || kind === "items" ? `${entry.name}: ` : "";
    const via = r.source === "user" ? " (from their personal vault)" : "";
    const detail = `${device}${r.credential.name}${via}`;
    // Logged against the organization being worked on, so its activity shows who used which credential on which device.
    if (field === "totp") {
      const settings = kind === "otp" ? { algorithm: entry.algorithm as OtpAlgorithm, digits: Number(entry.digits), period: Number(entry.period) } : undefined;
      const code = otpCode(plain, Date.now(), settings);
      // A live authenticator refreshes every period; one log entry per five minutes per person is enough.
      await audit(user, purpose === "copy" ? "credentials.totp_copied" : "credentials.totp_generated",
        { orgId, entityType: kind, entityId: id, detail, dedupeMinutes: purpose === "copy" ? 0 : 5 });
      return { value: code.code, next: code.next, remaining: code.remaining, period: code.period, digits: code.digits };
    }
    await audit(user, `credentials.${purpose === "copy" ? "copied" : "revealed"}`, { orgId, entityType: kind, entityId: id, detail });
    return { value: plain };
  } catch (err) {
    if (isRedirect(err)) throw err;
    return { error: message(err) };
  }
}

export async function revealSecretAction(orgId: string, id: string, field: string, kind = "credentials") {
  return revealForEntryAction(orgId, kind, id, field);
}

export async function fetchCertAction(orgId: string, host: string, port: number): Promise<{ cert?: FetchedCert; error?: string }> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  try {
    await requireOrg(orgId, "edit");
    return { cert: await fetchCertificate(host.trim(), port || 443) };
  } catch (err) {
    if (isRedirect(err)) throw err;
    return { error: message(err) };
  }
}

export async function recheckCertAction(orgId: string, id: string, _prev: FormState): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  try {
    const { user } = await requireOrg(orgId, "edit");
    const existing = await getEntry("certificates", orgId, id);
    if (!existing) return { error: "This certificate no longer exists." };
    if (!existing.host) return { error: "Add a host to this certificate first." };
    const cert = await fetchCertificate(String(existing.host), Number(existing.port) || 443);
    const values = Object.fromEntries(ENTITIES.certificates.fields.map((f) => [f.name, (existing[f.name] as string | number | null) ?? null]));
    const changed = await updateEntry("certificates", existing, { ...values, ...cert }, user.id);
    if (changed) await audit(user, "certificates.updated", { orgId, entityType: "certificates", entityId: id, detail: `${existing.name}: refreshed from host` });
    revalidatePath(`/orgs/${orgId}/certificates/${id}`);
    return { ok: changed ? `Updated from ${existing.host}. Now expires ${cert.notAfter}.` : "The host still presents the same certificate." };
  } catch (err) {
    if (isRedirect(err)) throw err;
    return { error: message(err) };
  }
}

// ---------- User administration ----------

export async function createUserAction(_prev: FormState, form: FormData): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  const admin = await requireAdmin();
  const email = str(form, "email").toLowerCase();
  const name = str(form, "name");
  const password = String(form.get("password") ?? "");
  const role = str(form, "role") === "admin" ? "admin" : "member";
  if (!name || !EMAIL.test(email)) return { error: "Enter a name and a valid email address." };
  // An empty password creates an SSO-only account.
  if (password) {
    const problem = passwordProblem(password);
    if (problem) return { error: problem };
  }
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing) return { error: "A user with that email already exists." };
  await db.insert(users).values({ email, name, role, passwordHash: password ? await hashPassword(password) : null });
  await audit(admin, "user.created", { detail: `${email} (${role})` });
  revalidatePath("/admin/users");
  return { ok: `${name} was added.` };
}

export async function updateUserAction(userId: string, _prev: FormState, form: FormData): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  const admin = await requireAdmin();
  if (!isUuid(userId)) return { error: "Unknown user." };
  const [target] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!target) return { error: "Unknown user." };
  const role = str(form, "role") === "admin" ? "admin" : "member";
  const disabled = form.get("disabled") === "on";
  const password = String(form.get("password") ?? "");
  const ssoOnly = form.get("ssoOnly") === "on";
  const reset2fa = form.get("reset2fa") === "on";
  if (target.id === admin.id && (role !== "admin" || disabled || ssoOnly)) {
    return { error: "You cannot remove your own administrator access, password or account." };
  }
  const patch: Partial<typeof users.$inferInsert> = { role, disabled };
  if (ssoOnly) {
    patch.passwordHash = null;
  } else if (password) {
    const problem = passwordProblem(password);
    if (problem) return { error: problem };
    patch.passwordHash = await hashPassword(password);
  }
  await db.update(users).set(patch).where(eq(users.id, userId));
  if (reset2fa && target.totpEnabled) {
    if (target.id === admin.id) return { error: "Turn off your own two-factor sign-in from your Account page." };
    await adminReset2fa(userId);
    await audit(admin, "user.2fa_reset", { detail: target.email });
  }
  if (disabled || password || ssoOnly) await destroyUserSessions(userId);
  await audit(admin, "user.updated", { detail: `${target.email}: role ${role}${disabled ? ", disabled" : ""}${ssoOnly ? ", password removed" : password ? ", password reset" : ""}` });
  revalidatePath("/admin/users");
  return { ok: "Saved." };
}

// ---------- Folders and the navigation tree ----------

export async function loadTreeAction(orgId: string): Promise<OrgTree | null> {
  try {
    await requireOrg(orgId);
    return await loadTree(orgId);
  } catch (err) {
    if (isRedirect(err)) throw err;
    return null;
  }
}

export async function saveFolderAction(orgId: string, folderId: string | null, _prev: FormState, form: FormData): Promise<FormState> {
  let target: string;
  try {
    const { user } = await requireOrg(orgId, "edit");
    const name = str(form, "name");
    const icon = str(form, "icon") || "folder";
    if (!name || name.length > 120) return { error: "Enter a folder name (up to 120 characters)." };
    if (!FOLDER_ICONS.some(([v]) => v === icon)) return { error: "Unknown folder icon." };
    const parentId = await resolveFolder(orgId, form.get("parentId"));
    if (folderId) {
      const existing = await getFolder(orgId, folderId);
      if (!existing) return { error: "This folder no longer exists." };
      if (parentId && descendantIds(await listFolders(orgId), folderId).has(parentId)) {
        return { error: "A folder cannot be moved inside itself." };
      }
      await db.update(folders).set({ name, icon, parentId, updatedAt: new Date() }).where(eq(folders.id, folderId));
      await audit(user, "folder.updated", { orgId, entityType: "folders", entityId: folderId, detail: name });
      target = folderId;
    } else {
      const [row] = await db.insert(folders).values({ orgId, name, icon, parentId }).returning({ id: folders.id });
      await audit(user, "folder.created", { orgId, entityType: "folders", entityId: row.id, detail: name });
      target = row.id;
    }
  } catch (err) {
    if (isRedirect(err)) throw err;
    return { error: message(err) };
  }
  redirect(`/orgs/${orgId}/folders/${target}`);
}

export async function deleteFolderAction(orgId: string, folderId: string) {
  const { user } = await requireOrg(orgId, "delete");
  const folder = await getFolder(orgId, folderId);
  if (!folder) redirect(`/orgs/${orgId}`);
  await deleteFolder(folder);
  await audit(user, "folder.deleted", { orgId, entityType: "folders", entityId: folderId, detail: `${folder.name} (contents moved up one level)` });
  redirect(folder.parentId ? `/orgs/${orgId}/folders/${folder.parentId}` : `/orgs/${orgId}`);
}
