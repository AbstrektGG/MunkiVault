// Licensing and update rules, with no database or network behind them so they can be tested.
//
// MunkiVault is included with MunkiWho Business and Enterprise. An install checks in with the customer's MunkiWho
// licence key at the same licence server MunkiSee and MunkiWho use (POST /v1/license/validate) and is
// licensed when that key's tenant holds an entitled MunkiWho licence carrying the 'munkivault' feature.
//
// The states follow MunkiSee's own (MunkiSee docs/licensing-modes.md), with one difference that
// matters for a vault: being unlicensed never locks anybody out of what they already stored. It makes
// the vault read-only. People can still sign in, view, reveal, copy and export.

export const LICENCE_FEATURE = "munkivault";
export const LICENSED_PRODUCT = "munkiwho";
/** How long a new install with a key may run before its first successful check-in. */
export const ACTIVATION_WINDOW_MS = 7 * 24 * 3_600_000;
/** How long a licensed install keeps working while the licence server cannot be reached. */
export const GRACE_MS = 7 * 24 * 3_600_000;
export const CHECK_EVERY_MS = 12 * 3_600_000;

export type Verdict = {
  entitled: boolean;
  /** Why not, when entitled is false. */
  reason: string | null;
  plan: string | null;
  expiresAt: string | null;
  trialEndsAt: string | null;
};

/** What is stored between check-ins (the key itself is stored separately, encrypted). */
export type LicenceRecord = {
  installedAt: string;
  lastCheckAt?: string | null;
  /** When the server last answered, whatever it said. */
  lastAnswerAt?: string | null;
  /** When the server last said this install is entitled. */
  lastOkAt?: string | null;
  verdict?: Verdict | null;
  /** The last failure to reach the server, cleared by the next answer. */
  error?: string | null;
};

export type LicenceState = "active" | "activating" | "grace" | "unlicensed";

export type LicenceStatus = {
  state: LicenceState;
  /** Whether content may be created, edited and deleted. */
  licensed: boolean;
  reason: string | null;
  /** Days left in the activation window or the grace period, when in one. */
  daysLeft: number | null;
};

type Product = { product?: unknown; entitled?: unknown; reason?: unknown; plan?: unknown; features?: unknown; accessLock?: unknown; expiresAt?: unknown; trialEndsAt?: unknown };

const str = (v: unknown) => (typeof v === "string" && v ? v : null);

/** Reads the licence server's answer to /v1/license/validate. */
export function verdictFrom(body: unknown): Verdict {
  const b = (body ?? {}) as { valid?: unknown; reason?: unknown; products?: unknown };
  const none = (reason: string): Verdict => ({ entitled: false, reason, plan: null, expiresAt: null, trialEndsAt: null });
  if (b.valid !== true) return none(str(b.reason) ?? "invalid");
  const products = Array.isArray(b.products) ? (b.products as Product[]) : [];
  const rows = products.filter((p) => p?.product === LICENSED_PRODUCT);
  if (!rows.length) return none("no_munkiwho");
  const usable = rows.find((p) => p.entitled === true);
  if (!usable) return none(str(rows[0].reason) ?? "munkiwho_inactive");
  const base = { plan: str(usable.plan), expiresAt: str(usable.expiresAt), trialEndsAt: str(usable.trialEndsAt) };
  if (usable.accessLock) return { entitled: false, reason: "locked", ...base };
  const features = Array.isArray(usable.features) ? usable.features : [];
  if (!features.includes(LICENCE_FEATURE)) return { entitled: false, reason: "not_included", ...base };
  return { entitled: true, reason: null, ...base };
}

const daysLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 86_400_000));

/** Where an install stands, from its stored record. */
export function licenceStatus(rec: LicenceRecord, hasKey: boolean, now = Date.now()): LicenceStatus {
  const unlicensed = (reason: string): LicenceStatus => ({ state: "unlicensed", licensed: false, reason, daysLeft: null });
  if (!hasKey) return unlicensed("no_key");

  // The server has answered: its word stands, unless that answer is too old to rely on.
  if (rec.verdict && rec.lastAnswerAt) {
    if (!rec.verdict.entitled) return unlicensed(rec.verdict.reason ?? "invalid");
    const ok = Date.parse(rec.lastOkAt ?? rec.lastAnswerAt);
    if (now - ok <= CHECK_EVERY_MS * 2) return { state: "active", licensed: true, reason: null, daysLeft: null };
    if (now - ok <= GRACE_MS) return { state: "grace", licensed: true, reason: "unreachable", daysLeft: daysLeft(ok + GRACE_MS, now) };
    return unlicensed("unreachable");
  }

  // Never answered: allowed for a short while after install, so an outage on the licence server's
  // side, or a check-in seconds away, does not refuse a new install.
  const installed = Date.parse(rec.installedAt);
  if (Number.isFinite(installed) && now - installed < ACTIVATION_WINDOW_MS) {
    return { state: "activating", licensed: true, reason: rec.error ? "unreachable" : null, daysLeft: daysLeft(installed + ACTIVATION_WINDOW_MS, now) };
  }
  return unlicensed(rec.error ? "unreachable" : "not_activated");
}

/** Plain words for a reason code, for the Licence tab and the banner. */
export function reasonText(reason: string | null): string {
  switch (reason) {
    case null: return "";
    case "no_key": return "No licence key has been entered.";
    case "not_found": return "The licence server does not recognise this key.";
    case "no_munkiwho": return "This key's account has no MunkiWho licence. MunkiVault is included with MunkiWho Business and Enterprise.";
    case "munkiwho_inactive": return "The MunkiWho licence on this account is not active.";
    case "not_included": return "The MunkiWho plan on this account does not include MunkiVault. It comes with MunkiWho Business and Enterprise.";
    case "locked": return "The MunkiWho licence on this account is locked, usually for an unpaid invoice.";
    case "unreachable": return "The licence server could not be reached.";
    case "not_activated": return "This install has never completed a check-in with the licence server.";
    case "expired": return "The licence has expired.";
    case "trial_expired": return "The trial has ended.";
    case "suspended": return "The licence is suspended.";
    case "cancelled": return "The licence has been cancelled.";
    case "unassigned": return "The licence is not assigned to an account.";
    default: return `The licence server reported: ${reason}.`;
  }
}

// ---------- Updates ----------

const VERSION_SHAPE = /^\d+\.\d+\.\d+$/;
const SHA_SHAPE = /^[0-9a-f]{64}$/;

/** -1, 0 or 1. Anything that is not x.y.z sorts as oldest, so it is never offered as newer. */
export function compareVersions(a: string, b: string): number {
  const pa = VERSION_SHAPE.test(a) ? a.split(".").map(Number) : null;
  const pb = VERSION_SHAPE.test(b) ? b.split(".").map(Number) : null;
  if (!pa || !pb) return pa ? 1 : pb ? -1 : 0;
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  return 0;
}

export type Release = { version: string; publishedAt: string | null; sizeBytes: number | null; sha256: string; url: string };

/** Reads GET /updates/munkivault. Throws on anything that is not a well-formed release. */
export function releaseFrom(body: unknown, base: string): Release {
  const b = (body ?? {}) as Record<string, unknown>;
  const version = str(b.version) ?? "";
  const sha256 = str(b.sha256) ?? "";
  if (!VERSION_SHAPE.test(version) || !SHA_SHAPE.test(sha256)) throw new Error("the update server sent a release without a valid version and SHA-256");
  const rel = str(b.url) ?? "/downloads/munkivault";
  // Only a path on the update server itself: never a link to somewhere else.
  const url = rel.startsWith("/") && !rel.startsWith("//") ? `${base}${rel}` : `${base}/downloads/munkivault`;
  return { version, sha256, url, publishedAt: str(b.publishedAt), sizeBytes: typeof b.sizeBytes === "number" ? b.sizeBytes : null };
}
