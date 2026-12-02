"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/access";
import { ssoConfig, writeSetting, encryptForSettings, retentionSettings, HEALTH_DEFAULTS, MIN_LENGTH_RANGE } from "@/lib/settings";
import { redirectUri, testSso } from "@/lib/oidc";
import type { FormState } from "./actions";
import { checkLicence, saveLicenceKey } from "@/lib/licence";
import { reasonText } from "@/lib/licence-rules";
import { checkForUpdates } from "@/lib/updates";
import { applyRetention } from "@/lib/trash";
import { blockInDemo, DEMO_REFUSAL, isDemo } from "@/lib/demo";

const str = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

function parseSso(form: FormData, currentSecret: string) {
  const issuer = str(form, "issuer").replace(/\/$/, "");
  const clientId = str(form, "clientId");
  const typed = String(form.get("clientSecret") ?? "");
  const clientSecret = form.get("clearSecret") === "on" ? "" : typed || currentSecret;
  const domains = str(form, "allowedDomains").split(/[,\s]+/).map((d) => d.trim().toLowerCase().replace(/^@/, "")).filter(Boolean);
  if (issuer) {
    let url: URL;
    try { url = new URL(issuer); } catch { throw new Error("The issuer must be a full URL, for example https://login.microsoftonline.com/<tenant-id>/v2.0"); }
    if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) throw new Error("The issuer must use https.");
  }
  if (domains.some((d) => !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d))) throw new Error("Allowed domains must look like contoso.com, separated by commas.");
  return {
    enabled: form.get("enabled") === "on", issuer, clientId, clientSecret,
    name: str(form, "name").slice(0, 60) || "Single sign-on", allowedDomains: domains, autoProvision: form.get("autoProvision") === "on",
  };
}

export async function saveSsoAction(_prev: FormState, form: FormData): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  try {
    const admin = await requireAdmin();
    const current = await ssoConfig();
    const s = parseSso(form, current.clientSecret);
    if (s.enabled && (!s.issuer || !s.clientId)) return { error: "Enter the issuer and client ID before turning single sign-on on." };
    await writeSetting("sso", { ...s, clientSecret: s.clientSecret ? encryptForSettings(s.clientSecret) : "" }, admin.id);
    await audit(admin, "settings.sso_changed", { detail: `${s.enabled ? "On" : "Off"}: ${s.issuer || "no issuer"} (${s.clientId || "no client ID"})` });
    revalidatePath("/admin/sso");
    return { ok: s.enabled ? "Saved. The sign-in page now shows the single sign-on button." : "Saved. Single sign-on is off." };
  } catch (err) { return { error: err instanceof Error ? err.message : "Could not save." }; }
}

export async function testSsoAction(_prev: FormState, form: FormData): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  try {
    await requireAdmin();
    const current = await ssoConfig();
    const s = parseSso(form, current.clientSecret);
    if (!s.issuer || !s.clientId) return { error: "Enter the issuer and client ID first." };
    const found = await testSso({ ...s, redirectUri: redirectUri() });
    return { ok: `Connection works. ${found}` };
  } catch (err) {
    return { error: `Could not reach the identity provider: ${err instanceof Error ? err.message : String(err)}` };
  }
}

// Stops using the values saved here, so the OIDC_* environment variables apply again.
export async function resetSsoAction() {
  blockInDemo(); // The shared demo must not allow this (lib/demo.ts).
  const admin = await requireAdmin();
  await writeSetting("sso", null, admin.id);
  await audit(admin, "settings.sso_changed", { detail: "Using environment variables" });
  revalidatePath("/admin/sso");
}

export async function saveSecurityAction(_prev: FormState, form: FormData): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  const admin = await requireAdmin();
  const hours = Number(form.get("sessionHours"));
  if (!Number.isInteger(hours) || hours < 1 || hours > 720) return { error: "Session length must be between 1 and 720 hours." };
  const require2fa = form.get("require2fa") === "on";
  if (require2fa && admin.passwordHash && !admin.totpEnabled) {
    return { error: "Turn on two-factor sign-in for your own account first (Account page), so you are not locked out." };
  }
  await writeSetting("security", { require2fa, sessionHours: hours }, admin.id);
  await audit(admin, "settings.security_changed", { detail: `Two-factor ${require2fa ? "required" : "optional"}, sessions ${hours} h` });
  revalidatePath("/admin/security");
  return { ok: "Saved. The session length applies to new sign-ins." };
}

// ---------- Licence and updates ----------

export async function saveLicenceKeyAction(_prev: FormState, form: FormData): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  const admin = await requireAdmin();
  const key = String(form.get("licenceKey") ?? "").trim();
  if (key.length > 200) return { error: "That does not look like a licence key." };
  const v = await saveLicenceKey(key, admin.id);
  await audit(admin, "settings.licence_changed", { detail: key ? `Key ending ${key.slice(-4)}` : "Key removed" });
  revalidatePath("/", "layout");
  if (!key) return { ok: v.keySource === "environment" ? "Removed. The key from MUNKIVAULT_LICENSE_KEY applies again." : "Removed." };
  if (v.state === "active") return { ok: "Saved and verified. MunkiVault is licensed." };
  if (v.error) return { error: `Saved, but the licence server could not be reached: ${v.error}. It will try again within the hour.` };
  return { error: `Saved, but this key does not license MunkiVault. ${reasonText(v.reason)}` };
}

export async function checkLicenceNowAction(_prev: FormState): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  await requireAdmin();
  const v = await checkLicence();
  revalidatePath("/", "layout");
  if (v.error) return { error: `Could not reach the licence server: ${v.error}` };
  return v.licensed ? { ok: "Checked. MunkiVault is licensed." } : { error: reasonText(v.reason) || "Not licensed." };
}

export async function checkUpdatesNowAction(_prev: FormState): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  await requireAdmin();
  const u = await checkForUpdates();
  revalidatePath("/", "layout");
  if (u.error) return { error: `Could not reach the update server: ${u.error}` };
  return { ok: u.available && u.latest ? `Version ${u.latest.version} is available.` : `You are on the latest version (${u.current}).` };
}

export async function saveRetentionAction(_prev: FormState, form: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  // Recycle bin and Version history are separate forms: only the fields a form carries change.
  const current = await retentionSettings();
  const field = (name: keyof typeof current, label: string, max: number): number | null => {
    if (!form.has(name) && !form.has(`${name}Off`)) return current[name];
    if (form.get(`${name}Off`) === "on") return null;
    const n = Number(form.get(name));
    if (!Number.isInteger(n) || n < 1 || n > max) throw new Error(`${label} must be a whole number from 1 to ${max.toLocaleString("en")}, or turned off.`);
    return n;
  };
  let s;
  try {
    s = {
      binDays: field("binDays", "Days in the recycle bin", 3650),
      binMaxItems: field("binMaxItems", "Items in the recycle bin", 100000),
      historyDays: field("historyDays", "Days of version history", 36500),
      historyMaxVersions: field("historyMaxVersions", "Versions per entry", 10000),
    };
  } catch (err) { return { error: err instanceof Error ? err.message : "Check the values." }; }
  await writeSetting("retention", s, admin.id);
  const r = await applyRetention();
  const words = (v: number | null, unit: string) => (v === null ? "no limit" : `${v.toLocaleString("en")} ${unit}`);
  await audit(admin, "settings.retention_changed", { detail: `Recycle bin: ${words(s.binDays, "days")}, ${words(s.binMaxItems, "items")}. History: ${words(s.historyDays, "days")}, ${words(s.historyMaxVersions, "versions")}` });
  revalidatePath("/admin/recycle-bin"); revalidatePath("/admin/history"); revalidatePath("/trash");
  const done = [r.purged ? `${r.purged} item${r.purged === 1 ? "" : "s"} removed from the recycle bin` : "", r.versions ? `${r.versions} old version${r.versions === 1 ? "" : "s"} removed` : ""].filter(Boolean).join(", ");
  return { ok: `Saved.${done ? ` Applied now: ${done}.` : " Nothing needed removing yet."}` };
}

export async function saveHealthAction(_prev: FormState, form: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  const off = form.get("oldAfterDaysOff") === "on";
  const days = Number(form.get("oldAfterDays"));
  const minLength = Number(form.get("minLength"));
  if (!off && (!Number.isInteger(days) || days < 1 || days > 3650)) return { error: "Old after must be a whole number of days from 1 to 3,650, or turned off." };
  const [lo, hi] = MIN_LENGTH_RANGE;
  if (!Number.isInteger(minLength) || minLength < lo || minLength > hi) return { error: `Minimum length must be from ${lo} to ${hi} characters.` };
  const s = { oldAfterDays: off ? null : days, minLength };
  await writeSetting("health", s, admin.id);
  await audit(admin, "settings.health_changed", { detail: `Old after: ${off ? "off" : `${days} days`}. Minimum length: ${minLength}${minLength === HEALTH_DEFAULTS.minLength ? " (default)" : ""}` });
  revalidatePath("/admin/password-health"); revalidatePath("/health");
  return { ok: "Saved. The Password health report uses the new rules straight away." };
}
