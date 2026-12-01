import Link from "next/link";
import { desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { assets, auditLog, certificates, changes, checklistRuns, credentials, documents, organizations } from "@/db/schema";
import { and, asc, gte, lte, or } from "drizzle-orm";
import { CHANGE_STATUSES, changeRef, type ChangeStatus } from "@/lib/procedures";
import { fmtDateTime } from "@/lib/format";
import { favouritesFor, recentFor } from "@/lib/extras";
import { EntryIcon } from "@/components/icons";
import { requireUser } from "@/lib/auth";
import { accessibleOrgs } from "@/lib/access";
import { upcomingExpirations } from "@/lib/expirations";
import { AuditTable, Empty, ExpiryBadge, PageHead, fmtDate } from "@/components/server";

export const metadata = { title: "Dashboard" };

export default async function Dashboard() {
  const user = await requireUser();
  const orgs = await accessibleOrgs(user);
  const ids = orgs.map((o) => o.id);
  const count = async (t: typeof assets | typeof credentials | typeof certificates | typeof documents) =>
    ids.length ? db.$count(t, inArray(t.orgId, ids)) : 0;
  const [nAssets, nCreds, nCerts, nDocs, expiring, activity] = await Promise.all([
    count(assets), count(credentials), count(certificates), count(documents),
    upcomingExpirations(orgs, 60),
    ids.length
      ? db.select({ id: auditLog.id, createdAt: auditLog.createdAt, actor: auditLog.actor, action: auditLog.action, detail: auditLog.detail, ip: sql<null>`null`, orgName: organizations.name })
          .from(auditLog).innerJoin(organizations, eq(organizations.id, auditLog.orgId))
          .where(inArray(auditLog.orgId, ids)).orderBy(desc(auditLog.createdAt)).limit(12)
      : [],
  ]);
  const shared = orgs.filter((o) => !o.ownerId).map((o) => o.id);
  const soon = new Date(Date.now() + 14 * 86_400_000);
  const [myRuns, upcoming] = shared.length ? await Promise.all([
    db.select({ r: checklistRuns, orgName: organizations.name }).from(checklistRuns).innerJoin(organizations, eq(organizations.id, checklistRuns.orgId))
      .where(and(inArray(checklistRuns.orgId, shared), eq(checklistRuns.assigneeId, user.id), eq(checklistRuns.status, "open")))
      .orderBy(asc(checklistRuns.dueDate)).limit(6),
    db.select({ c: changes, orgName: organizations.name }).from(changes).innerJoin(organizations, eq(organizations.id, changes.orgId))
      .where(and(inArray(changes.orgId, shared), or(eq(changes.status, "submitted"),
        and(inArray(changes.status, ["approved", "in_progress"]), lte(changes.scheduledStart, soon), gte(changes.scheduledStart, new Date(Date.now() - 86_400_000))))))
      .orderBy(asc(changes.scheduledStart)).limit(6),
  ]) : [[], []];
  const [favs, recent] = await Promise.all([favouritesFor(user.id, ids), recentFor(user.id, ids, 8)]);
  const refList = (list: typeof favs, empty: string) => list.length ? (
    <table><tbody>{list.map((r) => (
      <tr key={`${r.kind}-${r.entityId}`}><td className="primary"><Link href={`/orgs/${r.orgId}/${r.kind}/${r.entityId}`} className="with-icon"><EntryIcon icon={r.icon} />{r.name}</Link></td><td className="muted small">{r.orgName.startsWith("Personal vault") ? "My vault" : r.orgName}</td></tr>
    ))}</tbody></table>
  ) : <Empty title={empty} />;
  const stats: [string, number, string][] = [
    ["Organizations", orgs.filter((o) => !o.ownerId).length, "/orgs"], ["Systems", nAssets, "/orgs"], ["Credentials", nCreds, "/orgs"],
    ["Certificates", nCerts, "/expirations"], ["Documents", nDocs, "/orgs"],
    ["Expiring within 60 days", expiring.length, "/expirations"],
  ];
  return (
    <div className="stack">
      <PageHead title={`Welcome, ${user.name.split(" ")[0]}`} />
      {!orgs.some((o) => !o.ownerId) ? (
        <div className="card"><Empty title="No organizations yet">
          {user.role === "admin"
            ? <p>Create an organization for a customer or for your own infrastructure. <Link href="/orgs/new">Create one</Link></p>
            : <p>An administrator has not given you access to any organization yet.</p>}
        </Empty></div>
      ) : (
        <>
          <div className="grid-stats">
            {stats.map(([label, value, href]) => (
              <Link key={label} href={href} className="card stat"><div className="value">{value}</div><div className="label">{label}</div></Link>
            ))}
          </div>
          <section className="card">
            <div className="card-head"><h2>Expiring soon</h2><Link href="/expirations" className="small">View all</Link></div>
            {expiring.length ? (
              <div className="table-wrap"><table>
                <thead><tr><th>Item</th><th>Type</th><th>Organization</th><th>Date</th><th>Status</th></tr></thead>
                <tbody>
                  {expiring.slice(0, 8).map((e) => (
                    <tr key={`${e.kind}-${e.id}`}>
                      <td className="primary"><Link href={`/orgs/${e.orgId}/${e.kind}/${e.id}`}>{e.name}</Link></td>
                      <td>{e.what}</td>
                      <td><Link href={`/orgs/${e.orgId}`}>{e.orgName}</Link></td>
                      <td className="nowrap">{fmtDate(e.date)}</td>
                      <td><ExpiryBadge date={e.date} /></td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            ) : <Empty title="Nothing expires in the next 60 days" />}
          </section>
          <div className="grid-2" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <section className="card"><div className="card-head"><h2>Favourites</h2></div>{refList(favs, "Star an entry to keep it here")}</section>
            <section className="card"><div className="card-head"><h2>Recently used</h2></div>{refList(recent, "Entries you open appear here")}</section>
          </div>
          <div className="grid-2" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <section className="card">
              <div className="card-head"><h2>My checklists</h2><Link href="/checklists?status=open&mine=1" className="small">View all</Link></div>
              {myRuns.length ? <table><tbody>{myRuns.map(({ r, orgName }) => (
                <tr key={r.id}><td className="primary"><Link href={`/checklists/${r.id}`}>{r.name}</Link><div className="muted small">{orgName}</div></td>
                  <td className="nowrap small">{r.steps.filter((x) => x.done).length}/{r.steps.length}</td>
                  <td className="nowrap">{r.dueDate ? <ExpiryBadge date={r.dueDate} /> : null}</td></tr>
              ))}</tbody></table> : <Empty title="Nothing assigned to you" />}
            </section>
            <section className="card">
              <div className="card-head"><h2>Changes needing attention</h2><Link href="/registers" className="small">Change register</Link></div>
              {upcoming.length ? <table><tbody>{upcoming.map(({ c, orgName }) => (
                <tr key={c.id}><td className="primary"><Link href={`/registers/${c.id}`}><span className="mono">{changeRef(c.ref)}</span> {c.title}</Link><div className="muted small">{orgName}{c.scheduledStart ? ` · ${fmtDateTime(c.scheduledStart)}` : ""}</div></td>
                  <td><span className={`badge ${CHANGE_STATUSES[c.status as ChangeStatus]?.tone ?? ""}`}>{CHANGE_STATUSES[c.status as ChangeStatus]?.label}</span></td></tr>
              ))}</tbody></table> : <Empty title="No changes awaiting approval or scheduled in the next 14 days" />}
            </section>
          </div>
          <section className="card">
            <div className="card-head"><h2>Recent activity</h2></div>
            <AuditTable rows={activity} showOrg />
          </section>
        </>
      )}
    </div>
  );
}
