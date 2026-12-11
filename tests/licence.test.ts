import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACTIVATION_WINDOW_MS, CHECK_EVERY_MS, GRACE_MS, compareVersions, licenceStatus, releaseFrom, verdictFrom,
  type LicenceRecord,
} from "../src/lib/licence-rules";

const munkiwho = (over: Record<string, unknown> = {}) => ({
  product: "munkiwho", entitled: true, plan: "MunkiWho Team", features: ["munkiwho", "munkivault"], accessLock: null, ...over,
});

test("a MunkiWho licence carrying munkivault is entitled", () => {
  const v = verdictFrom({ valid: true, products: [munkiwho()] });
  assert.equal(v.entitled, true);
  assert.equal(v.plan, "MunkiWho Team");
});

test("a MunkiSee-only key does not license MunkiVault, even with the feature in the tenant union", () => {
  const v = verdictFrom({ valid: true, features: ["munkivault"], products: [{ product: "munkisee", entitled: true, features: ["munkivault"] }] });
  assert.deepEqual([v.entitled, v.reason], [false, "no_munkiwho"]);
});

test("a MunkiSee key whose tenant also holds MunkiWho is entitled through the MunkiWho licence", () => {
  const v = verdictFrom({ valid: true, products: [{ product: "munkisee", entitled: true, features: [] }, munkiwho()] });
  assert.equal(v.entitled, true);
});

test("each way a MunkiWho licence can fall short has its own reason", () => {
  assert.equal(verdictFrom({ valid: false, reason: "not_found" }).reason, "not_found");
  assert.equal(verdictFrom({ valid: true, products: [munkiwho({ entitled: false, reason: "trial_expired" })] }).reason, "trial_expired");
  assert.equal(verdictFrom({ valid: true, products: [munkiwho({ features: ["munkiwho"] })] }).reason, "not_included");
  assert.equal(verdictFrom({ valid: true, products: [munkiwho({ accessLock: { reason: "unpaid" } })] }).reason, "locked");
  assert.equal(verdictFrom(null).entitled, false);
});

const NOW = Date.parse("2026-12-01T00:00:00Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const ok = { entitled: true, reason: null, plan: "MunkiWho Team", expiresAt: null, trialEndsAt: null };

test("no key is unlicensed straight away", () => {
  assert.equal(licenceStatus({ installedAt: ago(0) }, false, NOW).state, "unlicensed");
});

test("a new install with a key gets the activation window, then is refused", () => {
  const fresh = licenceStatus({ installedAt: ago(3 * 86_400_000) }, true, NOW);
  assert.deepEqual([fresh.state, fresh.licensed, fresh.daysLeft], ["activating", true, 4]);
  const late = licenceStatus({ installedAt: ago(ACTIVATION_WINDOW_MS + 1) }, true, NOW);
  assert.deepEqual([late.state, late.licensed, late.reason], ["unlicensed", false, "not_activated"]);
});

test("an entitled answer is active, then grace while unreachable, then read-only", () => {
  const rec = (since: number): LicenceRecord => ({ installedAt: ago(30 * 86_400_000), lastAnswerAt: ago(since), lastOkAt: ago(since), verdict: ok });
  assert.equal(licenceStatus(rec(CHECK_EVERY_MS), true, NOW).state, "active");
  const grace = licenceStatus(rec(3 * 86_400_000), true, NOW);
  assert.deepEqual([grace.state, grace.licensed, grace.daysLeft], ["grace", true, 4]);
  assert.equal(licenceStatus(rec(GRACE_MS + 1), true, NOW).licensed, false);
});

test("a refusal from the server applies at once, whatever came before", () => {
  const s = licenceStatus({
    installedAt: ago(0), lastAnswerAt: ago(60_000), lastOkAt: ago(3_600_000),
    verdict: { ...ok, entitled: false, reason: "cancelled" },
  }, true, NOW);
  assert.deepEqual([s.licensed, s.reason], [false, "cancelled"]);
});

test("versions compare numerically, and malformed ones are never newer", () => {
  assert.equal(compareVersions("1.10.0", "1.9.9"), 1);
  assert.equal(compareVersions("0.1.0", "0.1.0"), 0);
  assert.equal(compareVersions("latest", "0.1.0"), -1);
});

test("a release must carry a version and hash, and links only to the update server", () => {
  const sha = "a".repeat(64);
  const r = releaseFrom({ version: "1.2.0", sha256: sha, url: "/downloads/munkivault", sizeBytes: 10 }, "https://api.munkisee.com");
  assert.equal(r.url, "https://api.munkisee.com/downloads/munkivault");
  assert.equal(releaseFrom({ version: "1.2.0", sha256: sha, url: "//evil.example/x" }, "https://api.munkisee.com").url, "https://api.munkisee.com/downloads/munkivault");
  assert.throws(() => releaseFrom({ version: "1.2", sha256: sha }, "https://x"));
  assert.throws(() => releaseFrom({ version: "1.2.0", sha256: "nope" }, "https://x"));
});
