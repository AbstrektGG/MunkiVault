import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { appSettings } from "@/db/schema";
import { decryptSecret, encryptSecret } from "./crypto";

// A short in-process cache: settings are read on most requests but change rarely.
const cache = new Map<string, { value: Record<string, unknown> | null; at: number }>();
const TTL = 10_000;

async function read(key: string): Promise<Record<string, unknown> | null> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, key)).limit(1);
  const value = row?.value ?? null;
  cache.set(key, { value, at: Date.now() });
  return value;
}

export async function writeSetting(key: string, value: Record<string, unknown> | null, userId: string | null) {
  if (value === null) await db.delete(appSettings).where(eq(appSettings.key, key));
  else await db.insert(appSettings).values({ key, value, updatedBy: userId, updatedAt: new Date() })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: userId, updatedAt: new Date() } });
  cache.delete(key);
}

export async function settingMeta(key: string) {
  const [row] = await db.select({ updatedAt: appSettings.updatedAt, updatedBy: appSettings.updatedBy }).from(appSettings).where(eq(appSettings.key, key)).limit(1);
  return row ?? null;
}

// ---------- Security ----------

export type SecuritySettings = { require2fa: boolean; sessionHours: number; source: "settings" | "environment" };

export async function securitySettings(): Promise<SecuritySettings> {
  const v = await read("security");
  if (v) return { require2fa: v.require2fa === true, sessionHours: clampHours(Number(v.sessionHours)), source: "settings" };
  return { require2fa: process.env.MUNKIVAULT_REQUIRE_2FA === "true", sessionHours: clampHours(Number(process.env.SESSION_HOURS ?? 12)), source: "environment" };
}
const clampHours = (n: number) => (Number.isFinite(n) ? Math.min(24 * 30, Math.max(1, Math.round(n))) : 12);

// ---------- Single sign-on ----------

export type SsoConfig = {
  enabled: boolean; issuer: string; clientId: string; clientSecret: string; name: string;
  allowedDomains: string[]; autoProvision: boolean; source: "settings" | "environment";
};

export async function ssoConfig(): Promise<SsoConfig> {
  const v = await read("sso");
  if (v) {
    let secret = "";
    try { secret = typeof v.clientSecret === "string" && v.clientSecret ? decryptSecret(v.clientSecret) : ""; } catch { secret = ""; }
    return {
      enabled: v.enabled === true, issuer: String(v.issuer ?? ""), clientId: String(v.clientId ?? ""), clientSecret: secret,
      name: String(v.name ?? "") || "Single sign-on", allowedDomains: Array.isArray(v.allowedDomains) ? v.allowedDomains.map(String) : [],
      autoProvision: v.autoProvision !== false, source: "settings",
    };
  }
  const issuer = process.env.OIDC_ISSUER?.trim() ?? "", clientId = process.env.OIDC_CLIENT_ID?.trim() ?? "";
  return {
    enabled: Boolean(issuer && clientId), issuer, clientId, clientSecret: process.env.OIDC_CLIENT_SECRET?.trim() ?? "",
    name: process.env.OIDC_NAME?.trim() || "Single sign-on",
    allowedDomains: (process.env.OIDC_ALLOWED_DOMAINS ?? "").split(",").map((d) => d.trim().toLowerCase()).filter(Boolean),
    autoProvision: process.env.OIDC_AUTO_PROVISION !== "false", source: "environment",
  };
}

export const encryptForSettings = (plain: string) => encryptSecret(plain);

// ---------- Integrations ----------

export async function readSetting<T extends Record<string, unknown>>(key: string): Promise<T | null> {
  return (await read(key)) as T | null;
}

const dec = (v: unknown) => { try { return typeof v === "string" && v ? decryptSecret(v) : ""; } catch { return ""; } };

export type BreachSettings = { enabled: boolean };
export async function breachSettings(): Promise<BreachSettings> {
  const s = await read("breach");
  return { enabled: Boolean(s?.enabled) };
}

// ---------- Password health ----------

// The rules the Password health report judges by (Settings, Password health).
export type HealthSettings = {
  oldAfterDays: number | null; // a password unchanged for longer than this is flagged Old; null turns the check off
  minLength: number;           // a password shorter than this is flagged Weak
};
export const HEALTH_DEFAULTS: HealthSettings = { oldAfterDays: 365, minLength: 10 };
export const MIN_LENGTH_RANGE = [6, 64] as const;

export async function healthSettings(): Promise<HealthSettings> {
  const s = await read("health");
  if (!s) return { ...HEALTH_DEFAULTS };
  const len = Number(s.minLength);
  return {
    oldAfterDays: s.oldAfterDays === null ? null : Number.isInteger(s.oldAfterDays) && (s.oldAfterDays as number) > 0 ? (s.oldAfterDays as number) : HEALTH_DEFAULTS.oldAfterDays,
    minLength: Number.isInteger(len) && len >= MIN_LENGTH_RANGE[0] && len <= MIN_LENGTH_RANGE[1] ? len : HEALTH_DEFAULTS.minLength,
  };
}

import type { SmtpConfig, SmtpOAuth } from "./smtp-auth";
export type { SmtpConfig } from "./smtp-auth";
export type NotifySettings = {
  teamsUrl: string; slackUrl: string; smtp: SmtpConfig | null; recipients: string[];
  digest: boolean; digestHour: number; digestDays: number; changes: boolean; checklists: boolean;
};
export async function notifySettings(): Promise<NotifySettings> {
  const s = (await read("notifications")) ?? {};
  const smtp = s.smtp as (Omit<SmtpConfig, "password"> & { password?: string }) | null | undefined;
  // OAuth secrets are stored encrypted, like the password.
  const o = (smtp?.oauth ?? {}) as SmtpOAuth;
  const oauth: SmtpOAuth = { ...o, clientSecret: dec(o.clientSecret), serviceAccount: dec(o.serviceAccount), refreshToken: dec(o.refreshToken) };
  return {
    teamsUrl: dec(s.teamsUrl), slackUrl: dec(s.slackUrl),
    smtp: smtp?.host ? { ...smtp, auth: smtp.auth ?? "password", password: dec(smtp.password), oauth } : null,
    recipients: Array.isArray(s.recipients) ? (s.recipients as string[]) : [],
    digest: s.digest !== false, digestHour: typeof s.digestHour === "number" ? s.digestHour : 8, digestDays: typeof s.digestDays === "number" ? s.digestDays : 30,
    changes: s.changes !== false, checklists: s.checklists !== false,
  };
}

export type EntraConnection = {
  id: string; name: string; tenantId: string; clientId: string; secret: string; orgId: string; folder: string; enabled: boolean;
  syncAs: string; lastSyncAt?: string; lastResult?: string; lastError?: string;
};
export async function entraConnections(): Promise<EntraConnection[]> {
  const s = await read("entra");
  return Array.isArray(s?.connections) ? (s.connections as EntraConnection[]) : [];
}
export const decryptSetting = dec;

// ---------- Retention ----------

// How long the recycle bin and version history keep things. null means no limit. Applied daily, and when
// saved (lib/trash.ts applyRetention). The newest version of every entry is always kept.
export type RetentionSettings = {
  binDays: number | null;            // days a deleted entry waits in the recycle bin
  binMaxItems: number | null;        // most entries the bin holds per organization; the oldest go first
  historyDays: number | null;        // days older versions are kept
  historyMaxVersions: number | null; // most versions kept per entry
};

export const RETENTION_DEFAULTS: RetentionSettings = { binDays: 30, binMaxItems: 1000, historyDays: null, historyMaxVersions: null };

export async function retentionSettings(): Promise<RetentionSettings> {
  const v = await read("retention");
  if (!v) return { ...RETENTION_DEFAULTS };
  const n = (x: unknown) => (typeof x === "number" && Number.isInteger(x) && x > 0 ? x : null);
  return { binDays: n(v.binDays), binMaxItems: n(v.binMaxItems), historyDays: n(v.historyDays), historyMaxVersions: n(v.historyMaxVersions) };
}
