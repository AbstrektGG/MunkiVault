import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { folders, integrationLinks, organizations } from "@/db/schema";
import { createEntry, getEntry, snapshotOf, updateEntry, type Values } from "./store";
import { entraConnections, decryptSetting, readSetting, writeSetting, type EntraConnection } from "./settings";

// Reads app registrations from Microsoft Entra ID with Microsoft Graph and keeps one "Azure service principal"
// entry per app, with its secret and certificate expiry dates, so they show in the dashboard's expirations and in alerts.
// Needs an app registration with the Application.Read.All application permission (admin consented).
// Graph never returns secret values, so stored client secrets are left alone.

const LOGIN = () => (process.env.ENTRA_LOGIN_URL ?? "https://login.microsoftonline.com").replace(/\/$/, "");
const GRAPH = () => (process.env.ENTRA_GRAPH_URL ?? "https://graph.microsoft.com").replace(/\/$/, "");
const START = "<!-- munkivault:entra:start -->", END = "<!-- munkivault:entra:end -->";

type Cred = { displayName?: string | null; hint?: string | null; endDateTime?: string | null; keyId?: string; type?: string; usage?: string };
type App = { id: string; appId: string; displayName: string; passwordCredentials?: Cred[]; keyCredentials?: Cred[] };

async function token(c: { tenantId: string; clientId: string; secret: string }) {
  const res = await fetch(`${LOGIN()}/${encodeURIComponent(c.tenantId)}/oauth2/v2.0/token`, {
    method: "POST", signal: AbortSignal.timeout(20_000),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: c.clientId, client_secret: c.secret, scope: `${GRAPH()}/.default` }),
  });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; error_description?: string; error?: string };
  if (!res.ok || !json.access_token) throw new Error(`Sign-in to Entra ID failed: ${(json.error_description ?? json.error ?? `status ${res.status}`).split("\r\n")[0]}`);
  return json.access_token;
}

export async function listApps(c: { tenantId: string; clientId: string; secret: string }): Promise<App[]> {
  const at = await token(c);
  const apps: App[] = [];
  let url: string | undefined = `${GRAPH()}/v1.0/applications?$select=id,appId,displayName,passwordCredentials,keyCredentials&$top=999`;
  for (let page = 0; url && page < 50; page++) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${at}` }, signal: AbortSignal.timeout(30_000) });
    const json = (await res.json().catch(() => ({}))) as { value?: App[]; "@odata.nextLink"?: string; error?: { message?: string } };
    if (!res.ok) throw new Error(res.status === 403 ? "Graph refused the request. Grant the app the Application.Read.All application permission and give admin consent." : `Graph answered ${res.status}: ${json.error?.message ?? ""}`.trim());
    apps.push(...(json.value ?? []));
    url = json["@odata.nextLink"];
  }
  return apps;
}

const day = (iso?: string | null) => (iso ? iso.slice(0, 10) : null);

// The date to track: the soonest expiry among credentials still valid, or the latest one when all have expired.
export function trackedExpiry(creds: Cred[], now = new Date()): string | null {
  const ends = creds.map((c) => c.endDateTime).filter((d): d is string => Boolean(d)).sort();
  if (!ends.length) return null;
  const today = now.toISOString().slice(0, 10);
  return day(ends.find((d) => day(d)! >= today) ?? ends[ends.length - 1]);
}

function credentialTable(app: App, connection: string) {
  const rows = [
    ...(app.passwordCredentials ?? []).map((c) => ["Client secret", c.displayName || (c.hint ? `${c.hint}...` : "Unnamed"), day(c.endDateTime) ?? "Never"]),
    ...(app.keyCredentials ?? []).map((c) => [c.usage === "Sign" ? "Signing certificate" : "Certificate", c.displayName || "Unnamed", day(c.endDateTime) ?? "Never"]),
  ].sort((a, b) => a[2].localeCompare(b[2]));
  const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
  return [START, `**Synced from Entra ID** (${cell(connection)}). This section is replaced on every sync.`, "",
    "| Type | Name | Expires |", "| --- | --- | --- |", ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`), END].join("\n");
}

export function mergeNotes(existing: string | null, block: string) {
  const text = existing ?? "";
  const a = text.indexOf(START), b = text.indexOf(END);
  if (a >= 0 && b > a) return `${text.slice(0, a)}${block}${text.slice(b + END.length)}`;
  return text.trim() ? `${block}\n\n${text}` : block;
}

async function folderFor(orgId: string, name: string) {
  if (!name) return null;
  const [f] = await db.select({ id: folders.id }).from(folders).where(and(eq(folders.orgId, orgId), isNull(folders.parentId), eq(folders.name, name))).limit(1);
  if (f) return f.id;
  const [row] = await db.insert(folders).values({ orgId, name, icon: "cloud" }).returning({ id: folders.id });
  return row.id;
}

export type SyncResult = { apps: number; created: number; updated: number; unchanged: number };

export async function syncConnection(c: EntraConnection): Promise<SyncResult> {
  const [org] = await db.select({ id: organizations.id, ownerId: organizations.ownerId }).from(organizations).where(eq(organizations.id, c.orgId)).limit(1);
  if (!org) throw new Error("The organization this connection writes to no longer exists.");
  const apps = (await listApps({ tenantId: c.tenantId, clientId: c.clientId, secret: decryptSetting(c.secret) }))
    .filter((a) => (a.passwordCredentials?.length ?? 0) + (a.keyCredentials?.length ?? 0) > 0);
  const source = `entra:${c.id}`;
  const links = new Map((await db.select().from(integrationLinks).where(eq(integrationLinks.source, source))).map((l) => [l.externalId, l]));
  const result: SyncResult = { apps: apps.length, created: 0, updated: 0, unchanged: 0 };
  let folderId: string | null | undefined;
  for (const app of apps) {
    const link = links.get(app.id);
    const existing = link && link.orgId === c.orgId ? await getEntry("items", c.orgId, link.entityId) : null;
    const base: Values = existing ? snapshotOf("items", existing) : { clientSecret: null, subscriptionId: null, notes: null };
    const values: Values = {
      ...base, name: app.displayName.slice(0, 500) || app.appId, tenantId: c.tenantId, clientId: app.appId,
      expiresAt: trackedExpiry([...(app.passwordCredentials ?? []), ...(app.keyCredentials ?? [])]),
      notes: mergeNotes((base.notes as string | null) ?? null, credentialTable(app, c.name)),
    };
    if (existing) {
      if (await updateEntry("items", existing, values, c.syncAs)) result.updated++; else result.unchanged++;
    } else {
      if (folderId === undefined) folderId = await folderFor(c.orgId, c.folder);
      const id = await createEntry("items", c.orgId, values, c.syncAs, folderId, "azure_sp");
      await db.insert(integrationLinks).values({ source, externalId: app.id, orgId: c.orgId, kind: "items", entityId: id })
        .onConflictDoUpdate({ target: [integrationLinks.source, integrationLinks.externalId], set: { orgId: c.orgId, entityId: id, updatedAt: new Date() } });
      result.created++;
    }
  }
  return result;
}

// Syncs one connection and records the outcome on it.
export async function runSync(id: string): Promise<{ ok?: SyncResult; error?: string }> {
  const all = await entraConnections();
  const c = all.find((x) => x.id === id);
  if (!c) return { error: "That connection no longer exists." };
  let out: { ok?: SyncResult; error?: string };
  try { out = { ok: await syncConnection(c) }; } catch (e) { out = { error: e instanceof Error ? e.message : String(e) }; }
  // Re-read in case the list changed while syncing.
  const latest = await entraConnections();
  const meta = (await readSetting<Record<string, unknown>>("entra")) ?? {};
  await writeSetting("entra", { ...meta, connections: latest.map((x) => x.id !== id ? x : {
    ...x, lastSyncAt: new Date().toISOString(),
    lastResult: out.ok ? `${out.ok.apps} app${out.ok.apps === 1 ? "" : "s"} with credentials: ${out.ok.created} added, ${out.ok.updated} updated, ${out.ok.unchanged} unchanged` : x.lastResult,
    lastError: out.error ?? "",
  }) }, null);
  return out;
}
