"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { isNull } from "drizzle-orm";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { requireAdmin, requireUser } from "@/lib/auth";
import { accessibleOrgs, audit, isUuid, permsForOrgs } from "@/lib/access";
import { checkBreaches, type BreachRun } from "@/lib/breach";
import { listApps, runSync } from "@/lib/entra";
import { broadcast, sendDigest, type Channel } from "@/lib/notify";
import { decryptSetting, encryptForSettings, entraConnections, notifySettings, readSetting, writeSetting } from "@/lib/settings";
import type { FormState } from "./actions";
import { blockInDemo, DEMO_REFUSAL, isDemo } from "@/lib/demo";
import { SMTP_AUTH_METHODS, parseServiceAccount } from "@/lib/smtp-auth";

const str = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const fail = (err: unknown): FormState => ({ error: err instanceof Error ? err.message : "Something went wrong." });

function webhook(form: FormData, key: string, stored: unknown): string {
  if (form.get(`clear_${key}`) === "on") return "";
  const typed = str(form, key);
  if (!typed) return typeof stored === "string" ? stored : "";
  let url: URL;
  try { url = new URL(typed); } catch { throw new Error("A webhook address must be a full URL starting with https://"); }
  if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) throw new Error("Webhook addresses must use https.");
  return encryptForSettings(typed);
}

// ---------- Alerts ----------

export async function saveAlertsAction(_prev: FormState, form: FormData): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  try {
    const admin = await requireAdmin();
    const prev = (await readSetting<Record<string, unknown>>("notifications")) ?? {};
    const prevSmtp = (prev.smtp ?? {}) as Record<string, unknown>;
    const recipients = str(form, "recipients").split(/[,;\s]+/).filter(Boolean);
    if (recipients.some((r) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r))) return { error: "Recipients must be email addresses separated by commas." };
    const host = str(form, "smtpHost"), port = Number(str(form, "smtpPort") || 587);
    const security = str(form, "smtpSecurity");
    if (host && (!Number.isInteger(port) || port < 1 || port > 65535)) return { error: "The SMTP port must be a number between 1 and 65535." };
    if (host && !["starttls", "tls", "none"].includes(security)) return { error: "Choose how to secure the SMTP connection." };
    const from = str(form, "smtpFrom");
    if (host && !/@/.test(from)) return { error: "Enter the From address, for example MunkiVault <munkivault@contoso.com>." };
    const auth = str(form, "smtpAuth") || "password";
    if (!SMTP_AUTH_METHODS.some(([m]) => m === auth)) return { error: "Choose how to sign in to the mail server." };
    const typedPw = String(form.get("smtpPassword") ?? "");
    const password = auth !== "password" || form.get("clear_smtpPassword") === "on" ? "" : typedPw ? encryptForSettings(typedPw) : (prevSmtp.password as string | undefined) ?? "";
    // OAuth 2.0 (lib/smtp-auth.ts). Secrets are stored encrypted; an empty box keeps the saved one.
    const prevOAuth = (prevSmtp.oauth ?? {}) as Record<string, string | undefined>;
    const secret = (name: string, key: string) => { const typed = String(form.get(name) ?? "").trim(); return typed ? encryptForSettings(typed) : prevOAuth[key] ?? ""; };
    const user = str(form, "smtpUser");
    let oauth: Record<string, string> | undefined;
    if (host && auth !== "password") {
      if (!/^[^@\s]+@[^@\s]+$/.test(user)) return { error: "Enter the mailbox to send as, for example alerts@contoso.com." };
      if (auth === "microsoft") {
        oauth = { tenantId: str(form, "smtpTenantId"), clientId: str(form, "smtpClientId"), clientSecret: secret("smtpClientSecret", "clientSecret") };
        if (!oauth.tenantId || !oauth.clientId || !oauth.clientSecret) return { error: "Enter the tenant ID, client ID and client secret for Microsoft 365." };
      } else if (auth === "google") {
        const typed = String(form.get("smtpServiceAccount") ?? "").trim();
        if (typed) { try { parseServiceAccount(typed); } catch (e) { return { error: e instanceof Error ? e.message : "Check the service account key." }; } }
        oauth = { serviceAccount: typed ? encryptForSettings(typed) : prevOAuth.serviceAccount ?? "" };
        if (!oauth.serviceAccount) return { error: "Paste the service account's JSON key." };
      } else {
        oauth = { clientId: str(form, "smtpClientId"), clientSecret: secret("smtpClientSecret", "clientSecret"), refreshToken: secret("smtpRefreshToken", "refreshToken"), tokenUrl: str(form, "smtpTokenUrl") };
        if (!oauth.clientId || !oauth.clientSecret || !oauth.refreshToken) return { error: "Enter the client ID, client secret and refresh token." };
        if (!/^https:\/\//.test(oauth.tokenUrl)) return { error: "The token URL must start with https://." };
      }
    }
    const hour = Number(str(form, "digestHour")), days = Number(str(form, "digestDays"));
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) return { error: "Choose the hour to send the daily summary." };
    if (!Number.isInteger(days) || days < 1 || days > 365) return { error: "The summary looks ahead between 1 and 365 days." };
    const value = {
      teamsUrl: webhook(form, "teamsUrl", prev.teamsUrl), slackUrl: webhook(form, "slackUrl", prev.slackUrl),
      smtp: host ? { host, port, security, auth, user, password, from, ...(oauth ? { oauth } : {}) } : null,
      recipients, digest: form.get("digest") === "on", digestHour: hour, digestDays: days,
      changes: form.get("changes") === "on", checklists: form.get("checklists") === "on",
    };
    await writeSetting("notifications", value, admin.id);
    const on = [value.teamsUrl && "Teams", value.slackUrl && "Slack", value.smtp && "email"].filter(Boolean).join(", ") || "no channels";
    await audit(admin, "settings.alerts_changed", { detail: `Alerts to ${on}` });
    revalidatePath("/admin/integrations");
    return { ok: "Saved." };
  } catch (err) { return fail(err); }
}

export async function testAlertAction(channel: Channel, _prev: FormState, _form: FormData): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  try {
    const admin = await requireAdmin();
    const s = await notifySettings();
    if (channel === "teams" && !s.teamsUrl) return { error: "Save a Teams webhook address first." };
    if (channel === "slack" && !s.slackUrl) return { error: "Save a Slack webhook address first." };
    if (channel === "email" && !s.smtp) return { error: "Save the SMTP settings first." };
    const [r] = await broadcast({ title: "Test alert from MunkiVault", text: `${admin.name} sent this from Settings, Integrations. Alerts will arrive here.`, link: { label: "Open MunkiVault", href: "/" } },
      { only: [channel], emailTo: channel === "email" ? (s.recipients.length ? s.recipients : [admin.email]) : undefined, settings: s });
    if (!r) return { error: "Nothing to send to." };
    return r.error ? { error: `Sending failed: ${r.error}` } : { ok: channel === "email" ? `Sent to ${(s.recipients.length ? s.recipients : [admin.email]).join(", ")}.` : "Sent. Check the channel." };
  } catch (err) { return fail(err); }
}

export async function sendDigestNowAction(_prev: FormState, _form: FormData): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  try {
    const admin = await requireAdmin();
    const r = await sendDigest();
    await audit(admin, "alerts.digest_sent", { detail: `${r.count} item(s)` });
    if (!r.sent) return { ok: "Nothing is expired or due, so there was nothing to send." };
    const failed = (r.results ?? []).filter((x) => x.error);
    if (!(r.results ?? []).length) return { error: "No channel is set up yet." };
    return failed.length ? { error: `Some channels failed: ${failed.map((f) => `${f.channel}: ${f.error}`).join("; ")}` } : { ok: `Sent a summary of ${r.count} item(s).` };
  } catch (err) { return fail(err); }
}

// ---------- Breached passwords ----------

const runText = (r: BreachRun) => r.error && !r.checked ? r.error
  : `Checked ${r.checked} password${r.checked === 1 ? "" : "s"}: ${r.breached} found in breaches.${r.skipped ? ` ${r.skipped} were already checked.` : ""}${r.failed ? ` ${r.failed} could not be checked${r.error ? ` (${r.error})` : ""}.` : ""}`;

export async function saveBreachAction(_prev: FormState, form: FormData): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  const admin = await requireAdmin();
  const enabled = form.get("enabled") === "on";
  await writeSetting("breach", { enabled }, admin.id);
  await audit(admin, "settings.breach_changed", { detail: enabled ? "Breached password checks on" : "Breached password checks off" });
  revalidatePath("/admin/password-health");
  return { ok: enabled ? "On. Passwords are checked daily; use Check now to start straight away." : "Off." };
}

export async function checkAllBreachesAction(_prev: FormState, _form: FormData): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  try {
    const admin = await requireAdmin();
    const r = await checkBreaches(undefined, true);
    await audit(admin, "health.breach_check", { detail: runText(r) });
    revalidatePath("/admin/password-health"); revalidatePath("/health");
    return r.error && !r.checked ? { error: r.error } : { ok: runText(r) };
  } catch (err) { return fail(err); }
}

// For anyone on the Password health page: checks only vaults where they can use secrets.
export async function checkMyBreachesAction(orgId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  try {
    const user = await requireUser();
    const orgs = await accessibleOrgs(user);
    const perms = await permsForOrgs(user, orgs);
    const ids = orgs.filter((o) => perms[o.id]?.includes("reveal") && (!orgId || o.id === orgId)).map((o) => o.id);
    if (!ids.length) return { error: "There are no vaults here where you can use secrets." };
    const r = await checkBreaches(ids);
    await audit(user, "health.breach_check", { detail: runText(r) });
    revalidatePath("/health");
    return r.error && !r.checked ? { error: r.error } : { ok: runText(r) };
  } catch (err) { return fail(err); }
}

// ---------- Microsoft Entra ID ----------

async function parseConnection(form: FormData, existingSecret: string) {
  const name = str(form, "name").slice(0, 80);
  const tenantId = str(form, "tenantId"), clientId = str(form, "clientId");
  const typed = String(form.get("secret") ?? "");
  const orgId = str(form, "orgId");
  if (!name) throw new Error("Give the connection a name, for example the customer's name.");
  if (!/^[0-9a-f-]{36}$/i.test(tenantId) && !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(tenantId)) throw new Error("The tenant ID is the directory's GUID or its domain, for example contoso.onmicrosoft.com.");
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) throw new Error("The client ID is the app registration's Application (client) ID, a GUID.");
  if (!typed && !existingSecret) throw new Error("Enter the client secret.");
  const [org] = isUuid(orgId) ? (await db.select({ id: organizations.id }).from(organizations).where(isNull(organizations.ownerId))).filter((o) => o.id === orgId) : [];
  if (!org) throw new Error("Choose the organization to keep the entries in.");
  return { name, tenantId, clientId, secret: typed ? encryptForSettings(typed) : existingSecret, orgId, folder: str(form, "folder").slice(0, 100), enabled: form.get("enabled") === "on" };
}

async function saveConnections(list: Awaited<ReturnType<typeof entraConnections>>, userId: string) {
  const meta = (await readSetting<Record<string, unknown>>("entra")) ?? {};
  await writeSetting("entra", { ...meta, connections: list }, userId);
}

export async function saveEntraAction(id: string | null, _prev: FormState, form: FormData): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  try {
    const admin = await requireAdmin();
    const all = await entraConnections();
    const existing = id ? all.find((c) => c.id === id) : null;
    if (id && !existing) return { error: "That connection no longer exists." };
    const parsed = await parseConnection(form, existing?.secret ?? "");
    const next = existing ? all.map((c) => (c.id === id ? { ...c, ...parsed, syncAs: admin.id } : c)) : [...all, { id: randomUUID(), ...parsed, syncAs: admin.id }];
    await saveConnections(next, admin.id);
    await audit(admin, "settings.entra_changed", { detail: `${existing ? "Updated" : "Added"} ${parsed.name} (tenant ${parsed.tenantId})` });
    revalidatePath("/admin/integrations");
    return { ok: existing ? "Saved." : "Added. Use Sync now to fetch the app registrations." };
  } catch (err) { return fail(err); }
}

export async function testEntraAction(_prev: FormState, form: FormData): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  try {
    await requireAdmin();
    const id = str(form, "id");
    const existing = id ? (await entraConnections()).find((c) => c.id === id) : null;
    const secret = String(form.get("secret") ?? "") || (existing ? decryptSetting(existing.secret) : "");
    const apps = await listApps({ tenantId: str(form, "tenantId"), clientId: str(form, "clientId"), secret });
    const withCreds = apps.filter((a) => (a.passwordCredentials?.length ?? 0) + (a.keyCredentials?.length ?? 0) > 0).length;
    return { ok: `Connected. ${apps.length} app registration${apps.length === 1 ? "" : "s"}, ${withCreds} with secrets or certificates.` };
  } catch (err) { return fail(err); }
}

export async function syncEntraAction(id: string, _prev: FormState, _form: FormData): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  try {
    const admin = await requireAdmin();
    const r = await runSync(id);
    await audit(admin, "integrations.entra_sync", { detail: r.error ?? `${r.ok!.created} added, ${r.ok!.updated} updated` });
    revalidatePath("/admin/integrations");
    return r.error ? { error: r.error } : { ok: `Done: ${r.ok!.apps} app${r.ok!.apps === 1 ? "" : "s"} with credentials, ${r.ok!.created} added, ${r.ok!.updated} updated, ${r.ok!.unchanged} unchanged.` };
  } catch (err) { return fail(err); }
}

export async function deleteEntraAction(id: string) {
  blockInDemo(); // The shared demo must not allow this (lib/demo.ts).
  const admin = await requireAdmin();
  const all = await entraConnections();
  const c = all.find((x) => x.id === id);
  if (!c) return;
  await saveConnections(all.filter((x) => x.id !== id), admin.id);
  await audit(admin, "settings.entra_changed", { detail: `Removed ${c.name}. Its entries were kept.` });
  revalidatePath("/admin/integrations");
}
