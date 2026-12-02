// How MunkiVault signs in to the SMTP server that sends alert email. Kept apart from lib/notify.ts, with
// no database behind it, so it can be tested against a local SMTP server.
//
//   password    a username and password (or none, for a relay that does not need sign-in)
//   microsoft   OAuth 2.0 for Microsoft 365: an Entra ID app registration's client credentials. MunkiVault
//               fetches an app-only token for Exchange Online itself; nobody signs in through a browser.
//   google      OAuth 2.0 for Google Workspace: a service account with domain-wide delegation, sending as
//               the mailbox in "Send as".
//   oauth       OAuth 2.0 for any other provider: a client ID, secret and refresh token, and its token URL.
//
// All three OAuth methods sign in with SASL XOAUTH2, which is what Exchange Online and Gmail accept.

export type SmtpAuthMethod = "password" | "microsoft" | "google" | "oauth";
export const SMTP_AUTH_METHODS: [SmtpAuthMethod, string][] = [
  ["password", "Username and password"],
  ["microsoft", "OAuth 2.0: Microsoft 365"],
  ["google", "OAuth 2.0: Google Workspace"],
  ["oauth", "OAuth 2.0: another provider"],
];

export type SmtpOAuth = {
  tenantId?: string; clientId?: string; clientSecret?: string;   // microsoft, oauth
  serviceAccount?: string;                                       // google: the key file's JSON
  refreshToken?: string; tokenUrl?: string;                       // oauth
};

export type SmtpConfig = {
  host: string; port: number; security: "starttls" | "tls" | "none"; from: string;
  auth?: SmtpAuthMethod;
  user: string;        // the mailbox signed in as (and sent from, for OAuth)
  password: string;    // auth "password" only
  oauth?: SmtpOAuth;
};

type FetchLike = typeof fetch;
const MS_LOGIN = () => (process.env.ENTRA_LOGIN_URL ?? "https://login.microsoftonline.com").replace(/\/$/, "");

// App-only tokens last about an hour; one is reused until a minute before it expires.
const tokenCache = new Map<string, { token: string; expires: number }>();

/** An Exchange Online access token for SMTP, by the client credentials flow. */
export async function microsoftSmtpToken(o: SmtpOAuth, fetchImpl: FetchLike = fetch): Promise<string> {
  if (!o.tenantId || !o.clientId || !o.clientSecret) throw new Error("Enter the tenant ID, client ID and client secret for Microsoft 365.");
  const key = `${o.tenantId}|${o.clientId}`;
  const hit = tokenCache.get(key);
  if (hit && hit.expires > Date.now() + 60_000) return hit.token;
  const res = await fetchImpl(`${MS_LOGIN()}/${encodeURIComponent(o.tenantId)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: o.clientId, client_secret: o.clientSecret, scope: "https://outlook.office365.com/.default" }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !body.access_token) {
    throw new Error(`Microsoft did not issue a token: ${body.error_description?.split("\r\n")[0] ?? body.error ?? `HTTP ${res.status}`}`);
  }
  tokenCache.set(key, { token: body.access_token, expires: Date.now() + (Number(body.expires_in) || 3600) * 1000 });
  return body.access_token;
}

/** Reads a Google service account key file, for the parts SMTP needs. */
export function parseServiceAccount(json: string): { clientId: string; privateKey: string; email: string } {
  let k: { client_id?: unknown; private_key?: unknown; client_email?: unknown; type?: unknown };
  try { k = JSON.parse(json); } catch { throw new Error("The service account key must be the JSON key file from Google Cloud."); }
  if (k.type !== "service_account" || typeof k.client_id !== "string" || typeof k.private_key !== "string") {
    throw new Error("That is not a service account key: it needs type service_account, client_id and private_key.");
  }
  return { clientId: k.client_id, privateKey: k.private_key, email: String(k.client_email ?? "") };
}

/** The `auth` option for nodemailer, for this configuration. */
export async function smtpAuth(smtp: SmtpConfig, fetchImpl: FetchLike = fetch): Promise<Record<string, unknown> | undefined> {
  const method = smtp.auth ?? "password";
  const o = smtp.oauth ?? {};
  if (method === "password") return smtp.user ? { user: smtp.user, pass: smtp.password } : undefined;
  if (!smtp.user) throw new Error("Enter the mailbox to send as.");
  if (method === "microsoft") return { type: "OAuth2", user: smtp.user, accessToken: await microsoftSmtpToken(o, fetchImpl) };
  if (method === "google") {
    const sa = parseServiceAccount(o.serviceAccount ?? "");
    return { type: "OAuth2", user: smtp.user, serviceClient: sa.clientId, privateKey: sa.privateKey };
  }
  if (!o.clientId || !o.clientSecret || !o.refreshToken || !o.tokenUrl) throw new Error("Enter the client ID, client secret, refresh token and token URL.");
  return { type: "OAuth2", user: smtp.user, clientId: o.clientId, clientSecret: o.clientSecret, refreshToken: o.refreshToken, accessUrl: o.tokenUrl };
}

/** For tests: forget cached tokens. */
export function clearTokenCache() { tokenCache.clear(); }
