import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { apiKeys, organizations, users } from "@/db/schema";
import type { User } from "./auth";

// API keys act as the administrator who created them, narrowed by scopes and, optionally, a list of
// organizations. Personal vaults are never reachable with a key. Only a SHA-256 hash is stored; the
// key itself is shown once when it is created.

export const SCOPES = [
  { key: "read", label: "Read", help: "List and read organizations, folders, entries and notes. Secret values are never included." },
  { key: "write", label: "Write", help: "Create, update and delete entries, folders and notes, and create organizations." },
  { key: "secrets", label: "Secrets", help: "Read passwords, keys and one-time codes. Every use is audited." },
] as const;
export type Scope = (typeof SCOPES)[number]["key"];
export const isScope = (v: unknown): v is Scope => SCOPES.some((s) => s.key === v);

export type ApiKey = typeof apiKeys.$inferSelect;
export type ApiCaller = { key: ApiKey; user: User };

const PREFIX = "mv_";
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export function newToken() {
  const token = PREFIX + randomBytes(32).toString("base64url");
  return { token, prefix: token.slice(0, 10), hash: hash(token) };
}

export async function createApiKey(input: { name: string; userId: string; scopes: Scope[]; orgIds: string[] | null; expiresAt: Date | null }) {
  const name = input.name.trim().replace(/\s+/g, " ");
  if (!name || name.length > 80) throw new Error("Give the key a name (up to 80 characters).");
  const scopes = [...new Set(input.scopes)].filter(isScope);
  if (!scopes.length) throw new Error("Choose at least one permission.");
  if (input.expiresAt && input.expiresAt.getTime() <= Date.now()) throw new Error("The expiry date must be in the future.");
  if (input.orgIds) {
    if (!input.orgIds.length) throw new Error("Choose at least one organization, or allow all of them.");
    const found = await db.select({ id: organizations.id }).from(organizations)
      .where(and(inArray(organizations.id, input.orgIds), isNull(organizations.ownerId)));
    if (found.length !== new Set(input.orgIds).size) throw new Error("One of the chosen organizations does not exist.");
  }
  const t = newToken();
  const [row] = await db.insert(apiKeys).values({
    name, prefix: t.prefix, hash: t.hash, userId: input.userId, scopes, orgIds: input.orgIds, expiresAt: input.expiresAt,
  }).returning();
  return { key: row, token: t.token };
}

export async function listApiKeys() {
  return db.select({ key: apiKeys, ownerName: users.name, ownerEmail: users.email, ownerDisabled: users.disabled, ownerRole: users.role })
    .from(apiKeys).innerJoin(users, eq(users.id, apiKeys.userId)).orderBy(desc(apiKeys.createdAt));
}

export async function revokeApiKey(id: string) {
  const [row] = await db.update(apiKeys).set({ revokedAt: new Date() }).where(and(eq(apiKeys.id, id), isNull(apiKeys.revokedAt))).returning();
  return row ?? null;
}

export function keyStatus(k: Pick<ApiKey, "revokedAt" | "expiresAt">, owner?: { disabled: boolean; role: string }) {
  if (k.revokedAt) return "revoked";
  if (k.expiresAt && k.expiresAt.getTime() <= Date.now()) return "expired";
  if (owner?.disabled) return "owner disabled";
  if (owner && owner.role !== "admin") return "owner not an administrator";
  return "active";
}

// ---------- Authentication of API requests ----------

export class ApiError extends Error {
  constructor(public status: number, message: string, public code = "error") { super(message); }
}

const RATE_LIMIT = Number(process.env.MUNKIVAULT_API_RATE_LIMIT) || 300; // requests per key per minute
const windows = new Map<string, { start: number; count: number }>();
let lastSweep = Date.now();

function rateLimit(keyId: string) {
  const now = Date.now();
  if (now - lastSweep > 300_000) { for (const [k, w] of windows) if (now - w.start > 60_000) windows.delete(k); lastSweep = now; }
  const w = windows.get(keyId);
  if (!w || now - w.start >= 60_000) { windows.set(keyId, { start: now, count: 1 }); return { remaining: RATE_LIMIT - 1, reset: 60 }; }
  w.count++;
  const reset = Math.ceil((w.start + 60_000 - now) / 1000);
  if (w.count > RATE_LIMIT) throw Object.assign(new ApiError(429, `Too many requests. The limit is ${RATE_LIMIT} a minute per key.`, "rate_limited"), { retryAfter: reset });
  return { remaining: RATE_LIMIT - w.count, reset };
}

const lastTouch = new Map<string, number>();

export function tokenFrom(headers: Headers): string | null {
  const auth = headers.get("authorization") ?? "";
  const m = /^Bearer\s+(\S+)$/i.exec(auth);
  return m?.[1] ?? headers.get("x-api-key")?.trim() ?? null;
}

export async function authenticate(headers: Headers, ip: string | null): Promise<ApiCaller & { limit: { remaining: number; reset: number } }> {
  const token = tokenFrom(headers);
  if (!token) throw new ApiError(401, "Send an API key in the Authorization header: Bearer mv_...", "unauthenticated");
  if (!token.startsWith(PREFIX) || token.length > 100) throw new ApiError(401, "The API key is not valid.", "unauthenticated");
  const h = hash(token);
  const [row] = await db.select({ key: apiKeys, user: users }).from(apiKeys).innerJoin(users, eq(users.id, apiKeys.userId)).where(eq(apiKeys.hash, h)).limit(1);
  if (!row || !timingSafeEqual(Buffer.from(row.key.hash), Buffer.from(h))) throw new ApiError(401, "The API key is not valid.", "unauthenticated");
  const status = keyStatus(row.key, row.user);
  if (status !== "active") throw new ApiError(401, `The API key is ${status}.`, "unauthenticated");
  const limit = rateLimit(row.key.id);
  // Record use at most once a minute per key, so busy integrations do not write on every call.
  const now = Date.now();
  if ((lastTouch.get(row.key.id) ?? 0) < now - 60_000) {
    lastTouch.set(row.key.id, now);
    await db.update(apiKeys).set({ lastUsedAt: new Date(), lastUsedIp: ip }).where(eq(apiKeys.id, row.key.id));
  }
  return { key: row.key, user: row.user, limit };
}

export const hasScope = (key: ApiKey, s: Scope) => key.scopes.includes(s);
export const allowsOrg = (key: ApiKey, orgId: string) => !key.orgIds || key.orgIds.includes(orgId);
