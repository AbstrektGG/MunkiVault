import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { groups, organizations, roles, sessions, users } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { masterKeyConfigured } from "@/lib/crypto";
import { securitySettings, ssoConfig } from "@/lib/settings";

export default async function SettingsOverview() {
  await requireAdmin();
  const [sso, security, [counts]] = await Promise.all([
    ssoConfig(), securitySettings(),
    db.select({
      users: sql<number>`(select count(*) from ${users} where not ${users.disabled})::int`,
      admins: sql<number>`(select count(*) from ${users} where ${users.role} = 'admin' and not ${users.disabled})::int`,
      withPassword: sql<number>`(select count(*) from ${users} where ${users.passwordHash} is not null and not ${users.disabled})::int`,
      with2fa: sql<number>`(select count(*) from ${users} where ${users.totpEnabled} and not ${users.disabled})::int`,
      orgs: sql<number>`(select count(*) from ${organizations} where ${organizations.ownerId} is null)::int`,
      groups: sql<number>`(select count(*) from ${groups})::int`,
      roles: sql<number>`(select count(*) from ${roles})::int`,
      sessions: sql<number>`(select count(*) from ${sessions} where ${sessions.expiresAt} > now())::int`,
    }).from(sql`(select 1) as one`),
  ]);
  const cards: [string, string, string, string?][] = [
    ["/admin/users", `${counts.users}`, `people (${counts.admins} administrator${counts.admins === 1 ? "" : "s"})`],
    ["/admin/groups", `${counts.groups}`, "groups"],
    ["/admin/roles", `${counts.roles}`, "roles"],
    ["/orgs", `${counts.orgs}`, "organizations"],
    ["/admin/security", `${counts.with2fa}/${counts.withPassword}`, "password accounts with two-factor", counts.withPassword && counts.with2fa < counts.withPassword ? "warn" : undefined],
    ["/admin/audit", `${counts.sessions}`, "active sessions"],
  ];
  const checks: [boolean, string, string][] = [
    [masterKeyConfigured(), "Encryption key loaded", "/admin/system"],
    [sso.enabled, sso.enabled ? `Single sign-on on (${sso.name})` : "Single sign-on off", "/admin/sso"],
    [security.require2fa, security.require2fa ? "Two-factor required for password accounts" : "Two-factor optional", "/admin/security"],
    [(process.env.APP_URL ?? "").startsWith("https://"), (process.env.APP_URL ?? "").startsWith("https://") ? "Served over HTTPS" : "Not served over HTTPS (fine on this computer only)", "/admin/system"],
  ];
  return (
    <div className="stack">
      <div className="grid-stats">
        {cards.map(([href, value, label, tone]) => <Link key={label} href={href} className={`card stat${tone ? ` stat-${tone}` : ""}`}><div className="value">{value}</div><div className="label">{label}</div></Link>)}
      </div>
      <section className="card">
        <div className="card-head"><h2>At a glance</h2></div>
        <ul className="checklist-summary">
          {checks.map(([ok, text, href]) => <li key={text}><span className={`dot ${ok ? "ok" : "off"}`} aria-hidden /><Link href={href}>{text}</Link></li>)}
        </ul>
      </section>
    </div>
  );
}
