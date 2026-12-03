import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  appSettings, changes, checklistRuns, checklistTemplates, entryTags, favourites, folders,
  organizations, recentItems, roles, users, type ChecklistRunStep,
} from "@/db/schema";
import { createEntry, parseForm } from "./store";
import { setLinkedCredentials } from "./credentials";
import { ensurePersonalVault } from "./vault";
import type { Kind } from "./entities";

// The MunkiVault demo, at app.munkiwho.com/vault/.
//
// MUNKIVAULT_DEMO=on turns one install into a sandbox for showing MunkiVault off: one click signs you
// in as the demo administrator and can look around and change things. Each visit gets a full hour:
// the clock starts when someone opens the demo, and when it runs out the whole vault is wiped and filled
// again with the same made-up customers. Between visits it waits, fresh, with no clock running. Nothing
// in it is real.
//
// It is not public. src/middleware.ts refuses every request that did not come through the MunkiSee
// server, which lets through only our own MunkiWho tenant while signed in (MunkiSee:
// api/src/services/vaultDemo.js). Everyone on that tenant shares the one demo vault.
//
// Because it is shared and meant for showing, the demo still refuses everything that would let it
// reach outside the vault or leave something behind for the next person: making this server connect to an address of their choosing
// (fetching a certificate, alerts, Entra ID, single sign-on, breach checks), uploading files, changing
// accounts, passwords and two-factor, and the licence and security settings. See blockInDemo.

export const isDemo = () => process.env.MUNKIVAULT_DEMO === "on";

export const DEMO_EMAIL = "demo@munkivault.demo";
const RESET_SETTING = "demo_state";

/** How long a visit lasts before the vault is wiped and filled again, in minutes. MUNKIVAULT_DEMO_RESET_MINUTES, default 60. */
export const resetMinutes = () => Math.min(24 * 60, Math.max(10, Number(process.env.MUNKIVAULT_DEMO_RESET_MINUTES) || 60));

export const DEMO_REFUSAL = "Not available in the demo. Everything else works: try adding, editing and revealing entries.";

/** Refuses an action the shared demo must not allow. A no-op on a normal install. */
export function blockInDemo() {
  if (isDemo()) throw new Error(DEMO_REFUSAL);
}

type DemoState = { resetAt?: string; endsAt?: string | null };

async function readState(): Promise<DemoState | null> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, RESET_SETTING)).limit(1);
  return (row?.value as DemoState | undefined) ?? null;
}

async function writeState(value: DemoState) {
  await db.insert(appSettings).values({ key: RESET_SETTING, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
}

/** When the vault was last filled, and when it will be wiped next (null while nobody has opened it since). */
export async function demoTimes(): Promise<{ lastReset: Date | null; nextReset: Date | null }> {
  const s = await readState();
  return {
    lastReset: typeof s?.resetAt === "string" ? new Date(s.resetAt) : null,
    nextReset: typeof s?.endsAt === "string" ? new Date(s.endsAt) : null,
  };
}

/** Due when the current visit's hour is up, or when the vault has never been filled. */
export async function demoResetDue(now = Date.now()): Promise<boolean> {
  const s = await readState();
  if (!s?.resetAt) return true;
  return typeof s.endsAt === "string" && now >= Date.parse(s.endsAt);
}

/**
 * Starts the clock. `fresh` is someone opening the demo (Enter the demo, or the MunkiWho link): they get
 * the full time from now, never less than whoever is already in it has left. Otherwise (any page) it only
 * starts a clock that is not running, for someone still signed in from an earlier visit.
 */
export async function startDemoClock(fresh: boolean, now = Date.now()): Promise<Date> {
  const s = (await readState()) ?? {};
  const running = typeof s.endsAt === "string" ? Date.parse(s.endsAt) : null;
  const full = now + resetMinutes() * 60_000;
  const ends = running !== null && running > now && (!fresh || running >= full) ? running : full;
  if (ends !== running) await writeState({ ...s, endsAt: new Date(ends).toISOString() });
  return new Date(ends);
}

/** The account every visitor signs in as. Has no password, so it can only be entered through the demo button. */
export async function demoUser() {
  const [u] = await db.select().from(users).where(eq(users.email, DEMO_EMAIL)).limit(1);
  if (u) return u;
  await resetDemo();
  const [created] = await db.select().from(users).where(eq(users.email, DEMO_EMAIL)).limit(1);
  return created;
}

// Kept across a reset: accounts and sessions (so visitors are not signed out mid-look), the built-in
// roles, settings and the migration record. Everything else is emptied.
const KEEP = new Set(["users", "sessions", "roles", "app_settings", "__drizzle_migrations"]);

let resetting: Promise<void> | null = null;

/** Wipes the vault and fills it with the sample customers again. */
export function resetDemo(): Promise<void> {
  if (!isDemo()) return Promise.reject(new Error("resetDemo only runs with MUNKIVAULT_DEMO=on"));
  resetting ??= doReset().finally(() => { resetting = null; });
  return resetting;
}

async function doReset() {
  const rows = await db.execute<{ tablename: string }>(sql`select tablename from pg_tables where schemaname = 'public'`);
  const wipe = rows.map((r) => r.tablename).filter((t) => !KEEP.has(t));
  if (wipe.length) await db.execute(sql.raw(`TRUNCATE ${wipe.map((t) => `"${t}"`).join(", ")} RESTART IDENTITY CASCADE`));
  await db.delete(roles).where(eq(roles.builtIn, false));
  await db.delete(users).where(ne(users.email, DEMO_EMAIL));
  await db.delete(appSettings).where(ne(appSettings.key, RESET_SETTING));
  await seed();
  // Filled and waiting: the next visitor starts the clock.
  await writeState({ resetAt: new Date().toISOString(), endsAt: null });
}

// ---------- The sample data ----------
//
// Two made-up customers and the provider's own infrastructure, with folders, systems, credentials,
// one-time codes, certificates (some due soon, so Expirations and the dashboard have something to
// say), documents, a checklist in progress and changes in the register. Every name, address, key and
// password is invented. The domains are .example and the addresses private, so nothing points anywhere.

const day = 86_400_000;
const dateIn = (days: number) => new Date(Date.now() + days * day).toISOString().slice(0, 10);

async function seed() {
  let [demo] = await db.select().from(users).where(eq(users.email, DEMO_EMAIL)).limit(1);
  if (!demo) [demo] = await db.insert(users).values({ email: DEMO_EMAIL, name: "Demo Administrator", role: "admin" }).returning();
  const [sam] = await db.insert(users).values({ email: "sam.taylor@munkivault.demo", name: "Sam Taylor", role: "member", disabled: true }).returning();
  const uid = demo.id;

  const add = async (kind: Kind, orgId: string, fields: Record<string, string>, folderId: string | null = null, type?: string) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    const values = await parseForm(kind, orgId, form, null, type);
    return createEntry(kind, orgId, values, uid, folderId, type);
  };
  const folder = async (orgId: string, name: string, icon = "folder", parentId: string | null = null) =>
    (await db.insert(folders).values({ orgId, name, icon, parentId }).returning({ id: folders.id }))[0].id;
  const org = async (name: string, kind: "customer" | "internal", description: string) =>
    (await db.insert(organizations).values({ name, kind, description }).returning({ id: organizations.id }))[0].id;
  const system = (o: string, f: string | null, name: string, type: string, host: string, ip: string, os: string, protocol: string, extra: Record<string, string> = {}) =>
    add("assets", o, { name, type, status: "active", hostname: host, ipAddress: ip, os, protocol, credentialSource: "linked", ...extra }, f);

  // --- Contoso Pharmacy ---
  const contoso = await org("Contoso Pharmacy", "customer", "Three-store pharmacy group. Microsoft 365, one on-site server, FortiGate at each store.");
  const cServers = await folder(contoso, "Servers", "servers");
  const cNetwork = await folder(contoso, "Network", "network");
  const cCloud = await folder(contoso, "Microsoft 365", "cloud");
  const cStores = await folder(contoso, "Stores", "site");
  const dc = await system(contoso, cServers, "CON-DC01", "server", "con-dc01.contoso.example", "10.20.0.10", "Windows Server 2022", "rdp",
    { manufacturer: "Dell", model: "PowerEdge T350", serialNumber: "8QXK2Y3", warrantyExpires: dateIn(41), location: "Head office comms cabinet",
      notes: "Domain controller, DNS and DHCP for head office. Backed up nightly to the NAS." });
  const nas = await system(contoso, cServers, "CON-NAS01", "storage", "con-nas01.contoso.example", "10.20.0.20", "DSM 7.2", "https",
    { manufacturer: "Synology", model: "DS923+", serialNumber: "2290QBR784512", warrantyExpires: dateIn(400) });
  const fw = await system(contoso, cNetwork, "Head office FortiGate", "firewall", "fw-ho.contoso.example", "10.20.0.1", "FortiOS 7.4.4", "https",
    { port: "8443", manufacturer: "Fortinet", model: "FortiGate 60F", serialNumber: "FGT60FTK21001234", warrantyExpires: dateIn(-12) });
  const cDomainAdmin = await add("credentials", contoso, { name: "Domain administrator", username: "CONTOSO\\itadmin", password: "Tq7#vLm9!pXr2wZe", url: "rdp://con-dc01.contoso.example",
    notes: "Break-glass account. Use your own named admin account day to day." }, cServers);
  const cNasAdmin = await add("credentials", contoso, { name: "NAS administrator", username: "nasadmin", password: "Wd8@nRt3$Kz6pYq1", url: "https://con-nas01.contoso.example:5001" }, cServers);
  const cFwAdmin = await add("credentials", contoso, { name: "FortiGate admin", username: "fwadmin", password: "Gx2!mPq7#Lr9vTs4", url: "https://fw-ho.contoso.example:8443", expiresAt: dateIn(9) }, cNetwork);
  await setLinkedCredentials({ id: dc, orgId: contoso }, [cDomainAdmin]);
  await setLinkedCredentials({ id: nas, orgId: contoso }, [cNasAdmin]);
  await setLinkedCredentials({ id: fw, orgId: contoso }, [cFwAdmin]);
  const cGlobal = await add("credentials", contoso, { name: "Microsoft 365 global admin", username: "admin@contosopharmacy.example", password: "Rv4$kNz8@hQs3yLw",
    url: "https://admin.microsoft.com", totp: "JBSWY3DPEHPK3PXP", notes: "Emergency access account. Excluded from conditional access. Check sign-in logs monthly." }, cCloud);
  await add("otp", contoso, { name: "Exchange Online break-glass MFA", issuer: "Microsoft", account: "breakglass@contosopharmacy.example", totp: "KRSXG5CTMVRXEZLUKN2XAZLR", algorithm: "SHA1", digits: "6", period: "30" }, cCloud);
  await add("items", contoso, { name: "Backup app registration", tenantId: "6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f", clientId: "c0ffee00-1234-4abc-9def-001122334455",
    clientSecret: "Xq8~demo.secret.value.not.real", expiresAt: dateIn(23) }, cCloud, "azure_sp");
  await add("items", contoso, { name: "Store Wi-Fi (staff)", ssid: "Contoso-Staff", security: "wpa2", wifiPassword: "Harbour-Lantern-82", vlan: "20" }, cStores, "wifi");
  await add("items", contoso, { name: "contosopharmacy.example", registrar: "Example Registrar", registrarUrl: "https://registrar.example", autoRenew: "no",
    nameservers: "ns1.registrar.example\nns2.registrar.example", expiresAt: dateIn(34) }, cCloud, "domain");
  const cCert = await add("certificates", contoso, { name: "remote.contosopharmacy.example", host: "remote.contosopharmacy.example", port: "443",
    subject: "CN=remote.contosopharmacy.example", issuer: "Example Issuing CA R3", notBefore: dateIn(-72), notAfter: dateIn(18),
    sans: "remote.contosopharmacy.example\nmail.contosopharmacy.example" }, cNetwork);
  await add("documents", contoso, { name: "New starter setup", content: [
    "# New starter setup",
    "",
    "1. Create the account in **Microsoft 365 admin** and assign a Business Premium licence.",
    "2. Add them to the right security group: `SG-Store-Staff` or `SG-Head-Office`.",
    "3. Enrol their laptop in Intune before handing it over.",
    "4. Add them to the dispensary system with their AHPRA number.",
    "",
    "> Pharmacists need MFA on the dispensary system as well as Microsoft 365.",
  ].join("\n") });

  // --- Northwind Legal ---
  const northwind = await org("Northwind Legal", "customer", "Twelve-person law firm. Fully cloud, one shared printer, a lot of PDFs.");
  const nCloud = await folder(northwind, "Cloud services", "cloud");
  const nOffice = await folder(northwind, "Office", "site");
  await add("credentials", northwind, { name: "Practice management system", username: "it.support@northwindlegal.example", password: "Pm5!vRq8#Wz2nLk7", url: "https://practice.example" }, nCloud);
  await add("credentials", northwind, { name: "Microsoft 365 global admin", username: "admin@northwindlegal.example", password: "Lc9$hTn4@Qx7mVp2", url: "https://admin.microsoft.com", totp: "MFRGGZDFMZTWQ2LK" }, nCloud);
  await add("items", northwind, { name: "PDF editor (12 seats)", product: "PDF Pro", vendor: "Example Software", version: "2026", licenseKey: "PDFP-7Q2K-9XM4-LR8T-DEMO",
    seats: "12", licensedTo: "Northwind Legal", purchaseDate: dateIn(-340), expiresAt: dateIn(25) }, nCloud, "software_license");
  const printer = await add("assets", northwind, { name: "Reception printer", type: "printer", status: "active", hostname: "prn-reception.northwind.example", ipAddress: "192.168.10.40",
    manufacturer: "Brother", model: "MFC-L8900CDW", serialNumber: "E78123K9N456", protocol: "https", credentialSource: "none" }, nOffice);
  await add("items", northwind, { name: "Alarm panel", site: "Level 3, 100 Example Street", code: "4815", duressCode: "4816", provider: "Example Monitoring", providerPhone: "1300 000 000", accountNumber: "EM-55123" }, nOffice, "alarm_code");
  await add("certificates", northwind, { name: "portal.northwindlegal.example", host: "portal.northwindlegal.example", subject: "CN=portal.northwindlegal.example",
    issuer: "Example Issuing CA R3", notBefore: dateIn(-150), notAfter: dateIn(-3) }, nCloud);

  // --- The provider's own infrastructure ---
  const ours = await org("Our infrastructure", "internal", "Our own tools and accounts.");
  const oTools = await folder(ours, "Tools", "passwords");
  await add("credentials", ours, { name: "RMM console", username: "ops@munkivault.demo", password: "Ry6#bNm2!kQw8zTe", url: "https://rmm.example", totp: "ONSWG4TFOQYWS3TPNY" }, oTools);
  await add("credentials", ours, { name: "Backup portal", username: "backups@munkivault.demo", password: "Bp3@vLx9$Hq5mRn2", url: "https://backup.example" }, oTools);
  await add("items", ours, { name: "Reset a locked-out user", language: "powershell",
    script: "# Unlock and force a password change at next sign-in\n$u = Read-Host 'Username'\nUnlock-ADAccount -Identity $u\nSet-ADUser -Identity $u -ChangePasswordAtLogon $true" }, oTools, "script");

  // --- The demo user's own personal vault ---
  const personal = await ensurePersonalVault(demo);
  await add("credentials", personal.id, { name: "My admin account", username: "demo.admin", password: "Personal-Vault-Only-Me-7", notes: "Only you can open your personal vault. Administrators included." });

  // --- Procedures ---
  const steps = (texts: string[]) => texts.map((text) => ({ id: randomUUID(), text }));
  const [patching] = await db.insert(checklistTemplates).values({ name: "Monthly server patching", description: "Second Tuesday, after hours.", createdBy: uid,
    steps: steps(["Check last night's backup completed", "Snapshot or confirm a restore point", "Install updates and restart", "Check services came back", "Note anything unusual on the system"]) }).returning();
  await db.insert(checklistTemplates).values({ name: "New starter", createdBy: uid,
    steps: steps(["Create the Microsoft 365 account", "Assign licence and groups", "Enrol the laptop", "Add to line-of-business apps", "Send the welcome email"]) });
  const runSteps: ChecklistRunStep[] = patching.steps.map((s, i) => ({ ...s, done: i < 2, ...(i < 2 ? { doneBy: uid, doneByName: demo.name, doneAt: new Date(Date.now() - (2 - i) * 3_600_000).toISOString() } : {}) }));
  await db.insert(checklistRuns).values({ orgId: contoso, templateId: patching.id, name: "Patching: CON-DC01", assetId: dc, assigneeId: uid, dueDate: dateIn(2), steps: runSteps, createdBy: uid });
  await db.insert(changes).values([
    { orgId: contoso, title: "Upgrade FortiOS to 7.4.5", category: "normal", risk: "medium", status: "submitted", assetIds: [fw], ownerId: uid, createdBy: uid,
      description: "Fixes a published SSL VPN vulnerability.", plan: "1. Back up the config\n2. Upgrade in the maintenance window\n3. Test VPN and store connectivity",
      rollback: "Boot the previous firmware partition and restore the config backup.", scheduledStart: new Date(Date.now() + 3 * day), scheduledEnd: new Date(Date.now() + 3 * day + 2 * 3_600_000) },
    { orgId: northwind, title: "Replace reception printer toner", category: "standard", risk: "low", status: "completed", assetIds: [printer], ownerId: sam.id, createdBy: uid,
      outcome: "Done. Page count noted.", completedAt: new Date(Date.now() - 5 * day) },
  ]);

  // --- A lived-in dashboard ---
  await db.insert(favourites).values([
    { userId: uid, orgId: contoso, kind: "credentials", entityId: cGlobal },
    { userId: uid, orgId: contoso, kind: "assets", entityId: dc },
  ]);
  await db.insert(recentItems).values([
    { userId: uid, orgId: contoso, kind: "credentials", entityId: cFwAdmin, viewedAt: new Date(Date.now() - 600_000) },
    { userId: uid, orgId: contoso, kind: "certificates", entityId: cCert, viewedAt: new Date(Date.now() - 1_800_000) },
  ]);
  await db.insert(entryTags).values([
    { orgId: contoso, kind: "credentials", entityId: cGlobal, tag: "break-glass" },
    { orgId: contoso, kind: "credentials", entityId: cDomainAdmin, tag: "break-glass" },
  ]);
  await db.update(users).set({ lastLoginAt: new Date() }).where(and(eq(users.id, uid)));
}
