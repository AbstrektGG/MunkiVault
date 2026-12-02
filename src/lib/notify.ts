import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import nodemailer from "nodemailer";
import { smtpAuth } from "./smtp-auth";
import { db } from "@/db";
import { changes, checklistRuns, organizations, users } from "@/db/schema";
import { upcomingExpirations } from "./expirations";
import { changeRef } from "./procedures";
import { notifySettings, readSetting, writeSetting, type NotifySettings, type SmtpConfig } from "./settings";

// Alerts to a Microsoft Teams channel, a Slack channel and email. Every send is best effort: a failing
// channel never breaks the action that triggered it, and the last error is shown under Settings, Integrations.

export type Note = { title: string; text?: string; items?: { label: string; detail?: string; href?: string }[]; more?: number; link?: { label: string; href: string } };
export type Channel = "teams" | "slack" | "email";

const appUrl = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const abs = (href: string) => (href.startsWith("http") ? href : `${appUrl()}${href}`);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000), redirect: "error" });
  if (!res.ok) throw new Error(`the webhook answered ${res.status} ${(await res.text().catch(() => "")).slice(0, 120)}`.trim());
}

// Teams: an Adaptive Card, which both Teams Workflows webhooks and the older incoming webhooks accept.
function teamsCard(n: Note) {
  const body: unknown[] = [{ type: "TextBlock", text: n.title, weight: "Bolder", size: "Medium", wrap: true }];
  if (n.text) body.push({ type: "TextBlock", text: n.text, wrap: true });
  for (const i of n.items ?? []) body.push({ type: "TextBlock", spacing: "Small", wrap: true, text: `${i.href ? `[${i.label}](${abs(i.href)})` : i.label}${i.detail ? `  \n${i.detail}` : ""}` });
  if (n.more) body.push({ type: "TextBlock", text: `and ${n.more} more`, isSubtle: true });
  return {
    type: "message",
    attachments: [{ contentType: "application/vnd.microsoft.card.adaptive", content: {
      $schema: "http://adaptivecards.io/schemas/adaptive-card.json", type: "AdaptiveCard", version: "1.4", body,
      ...(n.link ? { actions: [{ type: "Action.OpenUrl", title: n.link.label, url: abs(n.link.href) }] } : {}),
    } }],
  };
}

function slackMessage(n: Note) {
  const s = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const lines = (n.items ?? []).map((i) => `- ${i.href ? `<${abs(i.href)}|${s(i.label)}>` : s(i.label)}${i.detail ? `: ${s(i.detail)}` : ""}`);
  if (n.more) lines.push(`and ${n.more} more`);
  const blocks: unknown[] = [{ type: "header", text: { type: "plain_text", text: n.title.slice(0, 150) } }];
  if (n.text) blocks.push({ type: "section", text: { type: "mrkdwn", text: s(n.text) } });
  if (lines.length) blocks.push({ type: "section", text: { type: "mrkdwn", text: lines.join("\n").slice(0, 2900) } });
  if (n.link) blocks.push({ type: "section", text: { type: "mrkdwn", text: `<${abs(n.link.href)}|${s(n.link.label)}>` } });
  return { text: n.title, blocks };
}

function emailBody(n: Note) {
  const items = n.items ?? [];
  const text = [n.title, "", n.text ?? "", ...items.map((i) => `- ${i.label}${i.detail ? `: ${i.detail}` : ""}${i.href ? ` (${abs(i.href)})` : ""}`),
    n.more ? `and ${n.more} more` : "", n.link ? `\n${n.link.label}: ${abs(n.link.href)}` : ""].filter((l, idx) => l !== "" || idx === 1).join("\n");
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#141f18">
<h2 style="font-size:17px;margin:0 0 10px">${esc(n.title)}</h2>${n.text ? `<p>${esc(n.text)}</p>` : ""}
${items.length ? `<ul style="padding-left:18px">${items.map((i) => `<li style="margin:4px 0">${i.href ? `<a href="${esc(abs(i.href))}">${esc(i.label)}</a>` : esc(i.label)}${i.detail ? ` <span style="color:#657268">${esc(i.detail)}</span>` : ""}</li>`).join("")}</ul>` : ""}
${n.more ? `<p style="color:#657268">and ${n.more} more</p>` : ""}${n.link ? `<p><a href="${esc(abs(n.link.href))}">${esc(n.link.label)}</a></p>` : ""}
<p style="color:#909d93;font-size:12px">Sent by MunkiVault</p></div>`;
  return { text, html };
}

export async function sendEmail(smtp: SmtpConfig, to: string[], n: Note) {
  const transport = nodemailer.createTransport({
    host: smtp.host, port: smtp.port, secure: smtp.security === "tls", requireTLS: smtp.security === "starttls", ignoreTLS: smtp.security === "none",
    // A username and password, or OAuth 2.0 (lib/smtp-auth.ts).
    auth: await smtpAuth(smtp) as never, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
  });
  await transport.sendMail({ from: smtp.from, to, subject: `MunkiVault: ${n.title}`, ...emailBody(n) });
}

async function recordResult(results: { channel: Channel; error?: string }[]) {
  if (!results.length) return;
  const prev = (await readSetting<Record<string, unknown>>("notifications_state")) ?? {};
  const failed = results.filter((r) => r.error);
  await writeSetting("notifications_state", {
    ...prev, lastSentAt: new Date().toISOString(),
    ...(failed.length ? { lastError: failed.map((f) => `${f.channel}: ${f.error}`).join("; "), lastErrorAt: new Date().toISOString() } : {}),
  }, null);
}

// Sends to every configured channel. `emailTo` overrides the configured recipients; an empty list skips email.
export async function broadcast(n: Note, opts: { emailTo?: string[]; only?: Channel[]; settings?: NotifySettings } = {}) {
  const s = opts.settings ?? (await notifySettings());
  const want = (c: Channel) => !opts.only || opts.only.includes(c);
  const to = opts.emailTo ?? s.recipients;
  const jobs: [Channel, () => Promise<void>][] = [];
  if (want("teams") && s.teamsUrl) jobs.push(["teams", () => post(s.teamsUrl, teamsCard(n))]);
  if (want("slack") && s.slackUrl) jobs.push(["slack", () => post(s.slackUrl, slackMessage(n))]);
  if (want("email") && s.smtp && to.length) jobs.push(["email", () => sendEmail(s.smtp!, to, n)]);
  const results = await Promise.all(jobs.map(async ([channel, run]) => {
    try { await run(); return { channel }; } catch (e) { return { channel, error: e instanceof Error ? e.message : String(e) }; }
  }));
  await recordResult(results);
  return results;
}

// Runs a notification without holding up (or failing) the request that caused it.
export function later(task: () => Promise<unknown>) {
  void task().catch((e) => console.error("MunkiVault notification failed:", e));
}

// ---------- Events ----------

const sharedOrgs = () => db.select().from(organizations).where(isNull(organizations.ownerId));

// The daily summary of what is expired or due. Personal vaults are never included.
export async function sendDigest(): Promise<{ sent: boolean; count: number; results?: { channel: Channel; error?: string }[] }> {
  const s = await notifySettings();
  const list = (await upcomingExpirations(await sharedOrgs(), s.digestDays)).filter((e) => e.days >= -30);
  if (!list.length) return { sent: false, count: 0 };
  const expired = list.filter((e) => e.days < 0).length;
  const shown = list.slice(0, 40);
  const results = await broadcast({
    title: `${list.length} item${list.length === 1 ? "" : "s"} expired or due in the next ${s.digestDays} days`,
    text: expired ? `${expired} already expired.` : undefined,
    items: shown.map((e) => ({ label: `${e.name} (${e.what})`, detail: `${e.orgName}, ${e.days < 0 ? `expired ${-e.days} day${e.days === -1 ? "" : "s"} ago` : e.days === 0 ? "expires today" : `${e.days} day${e.days === 1 ? "" : "s"} left`}`, href: `/orgs/${e.orgId}/${e.kind}/${e.id}` })),
    more: list.length - shown.length || undefined,
    link: { label: "Open the Dashboard", href: "/#expirations" },
  }, { settings: s });
  return { sent: true, count: list.length, results };
}

export async function notifyChangeSubmitted(changeId: string) {
  const s = await notifySettings();
  if (!s.changes) return;
  const [row] = await db.select({ c: changes, org: organizations.name, by: users.name }).from(changes)
    .innerJoin(organizations, eq(organizations.id, changes.orgId)).leftJoin(users, eq(users.id, changes.createdBy))
    .where(and(eq(changes.id, changeId), eq(changes.status, "submitted"))).limit(1);
  if (!row) return;
  await broadcast({
    title: `${changeRef(row.c.ref)} needs approval: ${row.c.title}`,
    text: `${row.org}. Raised by ${row.by ?? "someone"}. Category ${row.c.category}, risk ${row.c.risk}.${row.c.scheduledStart ? ` Scheduled ${row.c.scheduledStart.toISOString().slice(0, 16).replace("T", " ")} UTC.` : ""}`,
    link: { label: "Review the change", href: `/registers/${row.c.id}` },
  }, { settings: s });
}

// Emails the person a checklist was assigned to (not the channels: it is personal).
export async function notifyChecklistAssigned(runId: string, byUserId: string) {
  const s = await notifySettings();
  if (!s.checklists || !s.smtp) return;
  const [row] = await db.select({ r: checklistRuns, org: organizations.name, email: users.email, disabled: users.disabled }).from(checklistRuns)
    .innerJoin(organizations, eq(organizations.id, checklistRuns.orgId)).innerJoin(users, eq(users.id, checklistRuns.assigneeId))
    .where(eq(checklistRuns.id, runId)).limit(1);
  if (!row || row.disabled || row.r.assigneeId === byUserId) return;
  await broadcast({
    title: `Checklist assigned to you: ${row.r.name}`,
    text: `${row.org}. ${row.r.steps.length} step${row.r.steps.length === 1 ? "" : "s"}${row.r.dueDate ? `, due ${row.r.dueDate}` : ""}.`,
    link: { label: "Open the checklist", href: `/checklists/${row.r.id}` },
  }, { settings: s, only: ["email"], emailTo: [row.email] });
}

// Whether the daily summary is due now (once a day, at or after the chosen hour in the server's timezone).
export async function digestDue(now = new Date()) {
  const s = await notifySettings();
  if (!s.digest || (!s.teamsUrl && !s.slackUrl && !(s.smtp && s.recipients.length))) return false;
  const state = (await readSetting<{ lastDigest?: string }>("notifications_state")) ?? {};
  const today = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false }).format(now));
  return state.lastDigest !== today && hour >= s.digestHour ? today : false;
}

export async function markDigest(day: string) {
  const prev = (await readSetting<Record<string, unknown>>("notifications_state")) ?? {};
  await writeSetting("notifications_state", { ...prev, lastDigest: day }, null);
}
