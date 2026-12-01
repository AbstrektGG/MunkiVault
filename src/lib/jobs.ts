import "server-only";
import { checkBreaches } from "./breach";
import { runSync } from "./entra";
import { digestDue, markDigest, sendDigest } from "./notify";
import { breachSettings, entraConnections, readSetting, writeSetting } from "./settings";

// Background work, run inside the app process every few minutes: the daily alert summary, the daily
// breached-password check and the daily Entra ID sync. Set MUNKIVAULT_JOBS=off to turn it off.
const EVERY = 5 * 60_000;
const DAY = 24 * 3_600_000;
let running = false;

export async function runDueJobs(now = new Date()) {
  if (running) return;
  running = true;
  try {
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
  setTimeout(() => void runDueJobs(), 20_000);
  setInterval(() => void runDueJobs(), EVERY).unref();
}
