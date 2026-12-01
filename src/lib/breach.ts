import "server-only";
import { createHash } from "node:crypto";
import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { breachChecks, organizations } from "@/db/schema";
import { decryptSecret } from "./crypto";
import { cipherHash, collectPasswords, type StoredPassword } from "./health";
import { breachSettings } from "./settings";

// Checks passwords against Have I Been Pwned's Pwned Passwords list using its k-anonymity range API:
// only the first 5 characters of the password's SHA-1 hash leave the server, and responses are padded
// so their size does not give anything away. No API key is needed.
const API = () => (process.env.HIBP_API_URL ?? "https://api.pwnedpasswords.com").replace(/\/$/, "");
const RECHECK_DAYS = 30;
const cache = new Map<string, { at: number; counts: Map<string, number> }>();

async function range(prefix: string): Promise<Map<string, number>> {
  const hit = cache.get(prefix);
  if (hit && Date.now() - hit.at < 6 * 3_600_000) return hit.counts;
  const res = await fetch(`${API()}/range/${prefix}`, { headers: { "Add-Padding": "true", "User-Agent": "MunkiVault" }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Have I Been Pwned answered ${res.status}.`);
  const counts = new Map<string, number>();
  for (const line of (await res.text()).split(/\r?\n/)) {
    const [suffix, n] = line.trim().split(":");
    if (suffix && n && Number(n) > 0) counts.set(suffix.toUpperCase(), Number(n));
  }
  cache.set(prefix, { at: Date.now(), counts });
  if (cache.size > 5000) cache.delete(cache.keys().next().value!);
  return counts;
}

export async function pwnedCount(password: string): Promise<number> {
  const sha1 = createHash("sha1").update(password).digest("hex").toUpperCase();
  return (await range(sha1.slice(0, 5))).get(sha1.slice(5)) ?? 0;
}

export type BreachRun = { checked: number; breached: number; skipped: number; failed: number; error?: string };

// Checks the passwords in the given organizations (all of them when omitted). Passwords already checked
// since they last changed, within the last 30 days, are skipped unless `force` is set.
export async function checkBreaches(orgIds?: string[], force = false): Promise<BreachRun> {
  if (!(await breachSettings()).enabled) return { checked: 0, breached: 0, skipped: 0, failed: 0, error: "Breach checking is turned off." };
  const ids = orgIds ?? (await db.select({ id: organizations.id }).from(organizations)).map((o) => o.id);
  const all = await collectPasswords(ids);
  const existing = ids.length ? await db.select().from(breachChecks).where(inArray(breachChecks.orgId, ids)) : [];
  const prev = new Map(existing.map((c) => [`${c.kind}:${c.entityId}:${c.field}`, c]));
  const fresh = Date.now() - RECHECK_DAYS * 86_400_000;
  const todo: StoredPassword[] = [];
  let skipped = 0;
  for (const p of all) {
    const c = prev.get(`${p.kind}:${p.id}:${p.field}`);
    if (!force && c && c.cipherHash === cipherHash(p.cipher) && c.checkedAt.getTime() > fresh) skipped++;
    else todo.push(p);
  }
  const run: BreachRun = { checked: 0, breached: 0, skipped, failed: 0 };
  // A few at a time, to be polite to the API.
  for (let i = 0; i < todo.length; i += 5) {
    await Promise.all(todo.slice(i, i + 5).map(async (p) => {
      let plain: string;
      try { plain = decryptSecret(p.cipher); } catch { run.failed++; return; }
      try {
        const count = await pwnedCount(plain);
        const values = { orgId: p.orgId, cipherHash: cipherHash(p.cipher), count, checkedAt: new Date() };
        await db.insert(breachChecks).values({ kind: p.kind, entityId: p.id, field: p.field, ...values })
          .onConflictDoUpdate({ target: [breachChecks.kind, breachChecks.entityId, breachChecks.field], set: values });
        run.checked++; if (count) run.breached++;
      } catch (e) { run.failed++; run.error = e instanceof Error ? e.message : String(e); }
    }));
  }
  return run;
}

export async function breachCoverage(orgIds: string[]) {
  if (!orgIds.length) return { total: 0, checked: 0, lastChecked: null as Date | null };
  const [all, checks] = await Promise.all([collectPasswords(orgIds), db.select().from(breachChecks).where(inArray(breachChecks.orgId, orgIds))]);
  const byKey = new Map(checks.map((c) => [`${c.kind}:${c.entityId}:${c.field}`, c]));
  const current = all.map((p) => byKey.get(`${p.kind}:${p.id}:${p.field}`)).filter((c, i) => c && c.cipherHash === cipherHash(all[i].cipher));
  const last = current.reduce<Date | null>((m, c) => (!m || c!.checkedAt > m ? c!.checkedAt : m), null);
  return { total: all.length, checked: current.length, lastChecked: last };
}

