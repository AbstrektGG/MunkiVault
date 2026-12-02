import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import nodemailer from "nodemailer";
import { SMTPServer } from "smtp-server";
import { clearTokenCache, microsoftSmtpToken, parseServiceAccount, smtpAuth, type SmtpConfig } from "../src/lib/smtp-auth";

// A local mail server that only accepts XOAUTH2, and a local token endpoint standing in for Microsoft and
// for "another provider", so sign-in is proved end to end without a real tenant.

const seen: { user?: string; token?: string; mail?: string }[] = [];
let tokenRequests: URLSearchParams[] = [];
let smtpPort = 0, tokenPort = 0;
const smtp = new SMTPServer({
  authMethods: ["XOAUTH2"], authOptional: false, disabledCommands: ["STARTTLS"],
  onAuth(auth, _session, cb) {
    seen.push({ user: auth.username, token: auth.accessToken });
    return auth.accessToken === "good-token" ? cb(null, { user: auth.username }) : cb(null, { data: { status: "401" } } as never);
  },
  onData(stream, _session, cb) { let d = ""; stream.on("data", (c) => (d += c)); stream.on("end", () => { seen.push({ mail: d }); cb(); }); },
});
const tokens = http.createServer((req, res) => {
  let body = ""; req.on("data", (c) => (body += c)); req.on("end", () => {
    const p = new URLSearchParams(body); tokenRequests.push(p);
    res.setHeader("content-type", "application/json");
    if (p.get("client_secret") !== "right-secret") { res.statusCode = 400; res.end(JSON.stringify({ error: "invalid_client", error_description: "AADSTS7000215: Invalid client secret provided.\r\nTrace ID: x" })); return; }
    res.end(JSON.stringify({ access_token: "good-token", expires_in: 3600, token_type: "Bearer" }));
  });
});

before(async () => {
  await new Promise<void>((r) => smtp.listen(0, "127.0.0.1", r));
  smtpPort = (smtp.server.address() as AddressInfo).port;
  await new Promise<void>((r) => tokens.listen(0, "127.0.0.1", r));
  tokenPort = (tokens.address() as AddressInfo).port;
  process.env.ENTRA_LOGIN_URL = `http://127.0.0.1:${tokenPort}`;
});
after(() => { smtp.close(); tokens.close(); });

const base = (over: Partial<SmtpConfig>): SmtpConfig => ({ host: "127.0.0.1", port: smtpPort, security: "none", from: "alerts@contoso.example", user: "alerts@contoso.example", password: "", ...over });
async function send(cfg: SmtpConfig) {
  const t = nodemailer.createTransport({ host: cfg.host, port: cfg.port, secure: false, ignoreTLS: true, auth: (await smtpAuth(cfg)) as never });
  await t.sendMail({ from: cfg.from, to: "it@contoso.example", subject: "MunkiVault: test", text: "hello" });
}

test("Microsoft 365: an app-only token from the client credentials flow, used over XOAUTH2", async () => {
  clearTokenCache(); tokenRequests = []; seen.length = 0;
  await send(base({ auth: "microsoft", oauth: { tenantId: "tenant-1", clientId: "app-1", clientSecret: "right-secret" } }));
  const p = tokenRequests[0];
  assert.equal(p.get("grant_type"), "client_credentials");
  assert.equal(p.get("scope"), "https://outlook.office365.com/.default");
  assert.equal(p.get("client_id"), "app-1");
  assert.deepEqual(seen[0], { user: "alerts@contoso.example", token: "good-token" });
  assert.match(seen[1].mail!, /Subject: MunkiVault: test/);
});

test("Microsoft 365: the token is reused until it nearly expires", async () => {
  clearTokenCache(); tokenRequests = [];
  const o = { tenantId: "tenant-1", clientId: "app-1", clientSecret: "right-secret" };
  await microsoftSmtpToken(o); await microsoftSmtpToken(o);
  assert.equal(tokenRequests.length, 1);
});

test("Microsoft 365: a refused secret says why, in Microsoft's words", async () => {
  clearTokenCache();
  await assert.rejects(microsoftSmtpToken({ tenantId: "t", clientId: "c", clientSecret: "wrong" }), /Microsoft did not issue a token: AADSTS7000215: Invalid client secret provided\.$/);
  await assert.rejects(microsoftSmtpToken({ tenantId: "t", clientId: "c" }), /tenant ID, client ID and client secret/);
});

test("Another provider: the refresh token is exchanged at its token URL, then XOAUTH2", async () => {
  tokenRequests = []; seen.length = 0;
  await send(base({ auth: "oauth", oauth: { clientId: "c", clientSecret: "right-secret", refreshToken: "r-1", tokenUrl: `http://127.0.0.1:${tokenPort}/token` } }));
  assert.equal(tokenRequests[0].get("grant_type"), "refresh_token");
  assert.equal(tokenRequests[0].get("refresh_token"), "r-1");
  assert.equal(seen[0].token, "good-token");
});

test("Google: the service account key is checked, and used as nodemailer's service client", async () => {
  const key = JSON.stringify({ type: "service_account", client_id: "1234", private_key: "-----BEGIN PRIVATE KEY-----\nx\n-----END PRIVATE KEY-----\n", client_email: "sa@p.iam.gserviceaccount.com" });
  assert.equal(parseServiceAccount(key).clientId, "1234");
  assert.throws(() => parseServiceAccount("{}"), /not a service account key/);
  assert.throws(() => parseServiceAccount("not json"), /JSON key file/);
  const a = await smtpAuth(base({ auth: "google", oauth: { serviceAccount: key } }));
  assert.deepEqual({ ...a, privateKey: "…" }, { type: "OAuth2", user: "alerts@contoso.example", serviceClient: "1234", privateKey: "…" });
});

test("Password sign-in is unchanged, and none at all for a relay", async () => {
  assert.deepEqual(await smtpAuth(base({ auth: "password", user: "u", password: "p" })), { user: "u", pass: "p" });
  assert.equal(await smtpAuth(base({ user: "", password: "" })), undefined);
  await assert.rejects(smtpAuth(base({ auth: "microsoft", user: "" })), /mailbox to send as/);
});
