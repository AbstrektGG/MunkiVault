import "server-only";
import { checkBreaches } from "./breach";
import { runSync } from "./entra";
import { digestDue, markDigest, sendDigest } from "./notify";
import { breachSettings, entraConnections, readSetting, writeSetting } from "./settings";
import { checkLicence, licenceCheckDue } from "./licence";
import { checkForUpdates, updateCheckDue } from "./updates";
import { applyRetention } from "./trash";
import { demoResetDue, isDemo, resetDemo } from "./demo";

// Background work, run inside the app process every few minutes: the licence check-in (every 12 hours),
// the update check (every 6 hours), the daily alert summary, the daily breached-password check and the
// daily Entra ID sync. Set MUNKIVAULT_JOBS=off to turn it off.
const EVERY = 5 * 60_000;
const DAY = 24 * 3_600_000;
let running = false;

export async function runDueJobs(now = new Date()) {
  if (running) return;
  running = true;
  try {
    // The demo runs one job: wiping the vault and filling it again when a visit's hour is up. Alerts,
    // breach checks, Entra ID sync, licence and update checks would all reach outside it.
    if (isDemo()) {
      if (await demoResetDue(now.getTime())) await resetDemo();
      return;
    }
    // First, and on their own: neither should wait behind, or be stopped by, a slow sync.
    if (await licenceCheckDue(now.getTime())) {
      const l = await checkLicence();
      if (l.error) console.warn("MunkiVault licence check:", l.error);
    }
    if (await updateCheckDue(now.getTime())) {
      const u = await checkForUpdates();
      if (u.error) console.warn("MunkiVault update check:", u.error);
    }

    // Recycle bin and version history retention, once a day.
    const kept = (await readSetting<{ lastRetentionRun?: string }>("jobs_state")) ?? {};
    if (!kept.lastRetentionRun || now.getTime() - Date.parse(kept.lastRetentionRun) > DAY) {
      await writeSetting("jobs_state", { ...kept, lastRetentionRun: now.toISOString() }, null);
      const r = await applyRetention(now);
      if (r.purged || r.versions) console.log(`MunkiVault retention: ${r.purged} removed from the recycle bin, ${r.versions} old versions removed`);
    }

    const day = await digestDue(now);
    if (day) { await markDigest(day); await sendDigest(); }

    const state = (await readSetting<{ lastBreachRun?: string }>("jobs_state")) ?? {};
    if ((await breachSettings()).enabled && (!state.lastBreachRun || now.getTime() - Date.parse(state.lastBreachRun) > DAY)) {
      await writeSetting("jobs_state", { ...state, lastBreachRun: now.toISOString() }, null);
      const r = await checkBreaches();
      if (r.error) console.warn("MunkiVault breach check:", r.error);
    }

    for (const c of await entraConnections()) {
      if (c.enabled && (!c.lastSyncAt || now.getTime() - Date.parse(c.lastSyncAt) > DAY)) {
        const r = await runSync(c.id);
        if (r.error) console.warn(`MunkiVault Entra sync (${c.name}):`, r.error);
      }
    }
  } catch (e) {
    console.error("MunkiVault background jobs:", e);
  } finally {
    running = false;
  }
}

export function startJobs() {
  const g = globalThis as { __munkiJobs?: boolean };
  if (g.__munkiJobs) return;
  g.__munkiJobs = true;
  setTimeout(() => void runDueJobs(), isDemo() ? 2_000 : 20_000);
  // The demo checks every minute, so its wipe lands when the banner says.
  setInterval(() => void runDueJobs(), isDemo() ? 60_000 : EVERY).unref();
}
