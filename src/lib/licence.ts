import "server-only";
import { readSetting, writeSetting } from "./settings";
import { decryptSecret, encryptSecret } from "./crypto";
import { APP_VERSION } from "./version";
import {
  CHECK_EVERY_MS, licenceStatus, verdictFrom,
  type LicenceRecord, type LicenceStatus, type Verdict,
} from "./licence-rules";

// MunkiVault's licence: the customer's MunkiWho licence key, checked in with the Munki licence server.
// The rules are in licence-rules.ts; this file stores the record and talks to the server.

const KEY_SETTING = "licence_key";
const RECORD_SETTING = "licence";

export const licenceServerUrl = () =>
  (process.env.MUNKIVAULT_LICENSE_SERVER_URL || process.env.LICENSE_SERVER_URL || "https://api.munkisee.com").replace(/\/+$/, "");

export type LicenceView = LicenceStatus & {
  keySource: "settings" | "environment" | null;
  keyHint: string | null;
  verdict: Verdict | null;
  lastCheckAt: string | null;
  lastOkAt: string | null;
  error: string | null;
};

/** The key in use: one saved under Settings wins over MUNKIVAULT_LICENSE_KEY. */
export async function licenceKey(): Promise<{ key: string; source: "settings" | "environment" } | null> {
  const saved = await readSetting<{ key?: string }>(KEY_SETTING);
  if (saved?.key) {
    try { return { key: decryptSecret(saved.key), source: "settings" }; } catch { /* unreadable: fall through */ }
  }
  const env = (process.env.MUNKIVAULT_LICENSE_KEY ?? "").trim();
  return env ? { key: env, source: "environment" } : null;
}

async function record(): Promise<LicenceRecord> {
  const rec = await readSetting<LicenceRecord>(RECORD_SETTING);
  if (rec?.installedAt) return rec;
  // The first time this runs is the start of the activation window.
  const fresh: LicenceRecord = { installedAt: new Date().toISOString() };
  await writeSetting(RECORD_SETTING, fresh, null);
  return fresh;
}

/** Shows the last four characters only. */
const hint = (key: string) => (key.length > 4 ? `•••• ${key.slice(-4)}` : "••••");

export async function licenceView(): Promise<LicenceView> {
  const [rec, key] = await Promise.all([record(), licenceKey()]);
  return {
    ...licenceStatus(rec, Boolean(key)),
    keySource: key?.source ?? null,
    keyHint: key ? hint(key.key) : null,
    verdict: rec.verdict ?? null,
    lastCheckAt: rec.lastCheckAt ?? null,
    lastOkAt: rec.lastOkAt ?? null,
    error: rec.error ?? null,
  };
}

/** Whether content may be created, edited and deleted right now. */
export async function isLicensed(): Promise<boolean> {
  // The demo carries no licence and never checks in (lib/demo.ts).
  if (process.env.MUNKIVAULT_DEMO === "on") return true;
  return (await licenceView()).licensed;
}

export const READ_ONLY_MESSAGE =
  "MunkiVault is read-only because it is not licensed. You can still view, reveal, copy and export. An administrator can fix this under Settings, Licence.";

/** For actions that change stored content. */
export async function requireLicensed() {
  if (!(await isLicensed())) throw new Error(READ_ONLY_MESSAGE);
}

/** Ask the licence server now, and store what it said. */
export async function checkLicence(fetchImpl: typeof fetch = fetch): Promise<LicenceView> {
  const rec = await record();
  const key = await licenceKey();
  const now = new Date().toISOString();
  if (!key) {
    await writeSetting(RECORD_SETTING, { installedAt: rec.installedAt }, null);
    return licenceView();
  }
  try {
    const res = await fetchImpl(`${licenceServerUrl()}/v1/license/validate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ licenseKey: key.key, appVersion: APP_VERSION, product: "munkivault" }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`the licence server answered ${res.status}`);
    const verdict = verdictFrom(await res.json());
    await writeSetting(RECORD_SETTING, {
      installedAt: rec.installedAt, lastCheckAt: now, lastAnswerAt: now,
      lastOkAt: verdict.entitled ? now : rec.lastOkAt ?? null, verdict, error: null,
    }, null);
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await writeSetting(RECORD_SETTING, { ...rec, lastCheckAt: now, error }, null);
  }
  return licenceView();
}

/** Saves a new key (or clears it with an empty string) and checks it at once. */
export async function saveLicenceKey(key: string, userId: string) {
  const trimmed = key.trim();
  await writeSetting(KEY_SETTING, trimmed ? { key: encryptSecret(trimmed) } : null, userId);
  // A different key is a different licence: forget what the server said about the old one.
  const rec = await record();
  await writeSetting(RECORD_SETTING, { installedAt: rec.installedAt }, null);
  return checkLicence();
}

/** True when a scheduled check-in is due. */
export async function licenceCheckDue(now = Date.now()): Promise<boolean> {
  if (process.env.MUNKIVAULT_DEMO === "on") return false;
  const rec = await record();
  if (!rec.lastCheckAt) return true;
  // Retry sooner while the server is unreachable, so an outage ends as soon as it is over.
  const every = rec.error ? 3_600_000 : CHECK_EVERY_MS;
  return now - Date.parse(rec.lastCheckAt) >= every;
}
