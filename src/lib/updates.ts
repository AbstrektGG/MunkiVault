import "server-only";
import { readSetting, writeSetting } from "./settings";
import { APP_VERSION } from "./version";
import { licenceServerUrl } from "./licence";
import { compareVersions, releaseFrom, type Release } from "./licence-rules";

// Update checking. Every few hours MunkiVault asks the Munki download server which release is current
// (GET /updates/munkivault, the same mechanism MunkiWho's Linux server uses) and tells administrators
// when a newer one exists. It never installs anything by itself: the app runs inside Docker or under
// npm and cannot replace itself, so the notice says which command to run.
//
// Set MUNKIVAULT_UPDATE_CHECK=off to turn it off.

const SETTING = "updates";
const EVERY_MS = 6 * 3_600_000;

export const updateServerUrl = () => (process.env.MUNKIVAULT_DOWNLOADS_URL || licenceServerUrl()).replace(/\/+$/, "");
export const updateCheckEnabled = () => process.env.MUNKIVAULT_UPDATE_CHECK !== "off" && process.env.MUNKIVAULT_DEMO !== "on";

type Stored = { latest?: Release | null; checkedAt?: string | null; error?: string | null };

export type UpdateStatus = {
  enabled: boolean;
  current: string;
  latest: Release | null;
  available: boolean;
  checkedAt: string | null;
  error: string | null;
};

export async function updateStatus(): Promise<UpdateStatus> {
  const s = (await readSetting<Stored>(SETTING)) ?? {};
  const latest = s.latest ?? null;
  return {
    enabled: updateCheckEnabled(),
    current: APP_VERSION,
    latest,
    available: Boolean(latest && compareVersions(latest.version, APP_VERSION) > 0),
    checkedAt: s.checkedAt ?? null,
    error: s.error ?? null,
  };
}

export async function checkForUpdates(fetchImpl: typeof fetch = fetch): Promise<UpdateStatus> {
  const base = updateServerUrl();
  const prev = (await readSetting<Stored>(SETTING)) ?? {};
  const checkedAt = new Date().toISOString();
  try {
    const res = await fetchImpl(`${base}/updates/munkivault`, { signal: AbortSignal.timeout(15_000), cache: "no-store" });
    if (res.status === 404) {
      await writeSetting(SETTING, { latest: null, checkedAt, error: null }, null);
    } else if (!res.ok) {
      throw new Error(`the update server answered ${res.status}`);
    } else {
      await writeSetting(SETTING, { latest: releaseFrom(await res.json(), base), checkedAt, error: null }, null);
    }
  } catch (e) {
    await writeSetting(SETTING, { ...prev, checkedAt, error: e instanceof Error ? e.message : String(e) }, null);
  }
  return updateStatus();
}

export async function updateCheckDue(now = Date.now()): Promise<boolean> {
  if (!updateCheckEnabled()) return false;
  const s = await readSetting<Stored>(SETTING);
  return !s?.checkedAt || now - Date.parse(s.checkedAt) >= EVERY_MS;
}
