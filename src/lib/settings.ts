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

export async function writeSetting(key: string, value: Record<string, unknown> | null, userId: string) {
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
