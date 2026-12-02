import Link from "next/link";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { assets, certificates, changes, checklistRuns, credentials, documents, organizations } from "@/db/schema";
import { and, asc, gte, lte, or } from "drizzle-orm";
import { CHANGE_STATUSES, changeRef, type ChangeStatus } from "@/lib/procedures";
import { fmtDateTime } from "@/lib/format";
import { favouritesFor, recentFor } from "@/lib/extras";
import { EntryIcon } from "@/components/icons";
import { requireUser } from "@/lib/auth";
import { accessibleOrgs } from "@/lib/access";
import { upcomingExpirations } from "@/lib/expirations";
import { Empty, ExpiryBadge, PageHead, fmtDate } from "@/components/server";
import { HeartPulse } from "lucide-react";

export const metadata = { title: "Dashboard" };

// Each dashboard list shows at most this many rows, with a link to the full list when there are more.
const CAP = 5;
const more = (n: number, href: string, label = "View all") => n > CAP ? <Link href={href} className="small">{label}</Link> : null;

// The expirations window choices; the dashboard lists everything expired or due inside the chosen one.
const WINDOWS = [30, 60, 90, 365];

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const user = await requireUser();
  const requested = Number((await searchParams).days);
  const days = WINDOWS.includes(requested) ? requested : 60;
  const orgs = await accessibleOrgs(user);
  const ids = orgs.map((o) => o.id);
  const count = async (t: typeof assets | typeof credentials | typeof certificates | typeof documents) =>
    ids.length ? db.$count(t, inArray(t.orgId, ids)) : 0;
  const [nAssets, nCreds, nCerts, nDocs, expiring] = await Promise.all([
    count(assets), count(credentials), count(certificates), count(documents),
    upcomingExpirations(orgs, days),
  ]);
  const shared = orgs.filter((o) => !o.ownerId).map((o) => o.id);
  const soon = new Date(Date.now() + 14 * 86_400_000);
  const [myRuns, upcoming] = shared.length ? await Promise.all([
    db.select({ r: checklistRuns, orgName: organizations.name }).from(checklistRuns).innerJoin(organizations, eq(organizations.id, checklistRuns.orgId))
      .where(and(inArray(checklistRuns.orgId, shared), eq(checklistRuns.assigneeId, user.id), eq(checklistRuns.status, "open")))
      .orderBy(asc(checklistRuns.dueDate)).limit(CAP + 1),
    db.select({ c: changes, orgName: organizations.name }).from(changes).innerJoin(organizations, eq(organizations.id, changes.orgId))
      .where(and(inArray(changes.orgId, shared), or(eq(changes.status, "submitted"),
        and(inArray(changes.status, ["approved", "in_progress"]), lte(changes.scheduledStart, soon), gte(changes.scheduledStart, new Date(Date.now() - 86_400_000))))))
      .orderBy(asc(changes.scheduledStart)).limit(CAP + 1),
  ]) : [[], []];
  const [favs, recent] = await Promise.all([favouritesFor(user.id, ids, CAP + 1), recentFor(user.id, ids, CAP + 1)]);
  const refList = (list: typeof favs, empty: string) => list.length ? (
    <table><tbody>{list.slice(0, CAP).map((r) => (
      <tr key={`${r.kind}-${r.entityId}`}><td className="primary"><Link href={`/orgs/${r.orgId}/${r.kind}/${r.entityId}`} className="with-icon"><EntryIcon icon={r.icon} />{r.name}</Link></td><td className="muted small">{r.orgName.startsWith("Personal vault") ? "My vault" : r.orgName}</td></tr>
    ))}</tbody></table>
  ) : <Empty title={empty} />;
  const stats: [string, number, string][] = [
    ["Organizations", orgs.filter((o) => !o.ownerId).length, "/orgs"], ["Systems", nAssets, "/orgs"], ["Credentials", nCreds, "/orgs"],
    ["Certificates", nCerts, "/#expirations"], ["Documents", nDocs, "/orgs"],
    [`Expiring within ${days === 365 ? "a year" : `${days} days`}`, expiring.length, "/#expirations"],
  ];
  return (
    <div className="stack">
      <PageHead eyebrow="Dashboard" title={`Welcome, ${user.name.split(" ")[0]}`} sub="What is due, what you use most, and what needs your attention.">
        <Link href="/health" className="btn"><HeartPulse size={15} />Password health</Link>
      </PageHead>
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
          <section className="card" id="expirations">
            <div className="card-head">
              <h2>Expirations</h2>
              <span className="input-row" style={{ gap: 6 }}>
                {WINDOWS.map((w) => <Link key={w} href={`/?days=${w}#expirations`} scroll={false} className={`btn btn-sm${w === days ? " btn-primary" : ""}`}>{w === 365 ? "1 year" : `${w} days`}</Link>)}
              </span>
            </div>
            {expiring.length ? (
              <div className="table-wrap" style={{ maxHeight: 440, overflowY: "auto" }}><table>
                <thead><tr><th>Item</th><th>Type</th><th>Organization</th><th>Date</th><th>Status</th></tr></thead>
                <tbody>
                  {expiring.map((e) => (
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
            ) : <Empty title={`Nothing expired or expiring in the next ${days === 365 ? "year" : `${days} days`}`} />}
          </section>
          <div className="grid-2" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <section className="card"><div className="card-head"><h2>Favourites</h2>{more(favs.length, "/favourites")}</div>{refList(favs, "Star an entry to keep it here")}</section>
            <section className="card"><div className="card-head"><h2>Recently used</h2>{more(recent.length, "/recent")}</div>{refList(recent, "Entries you open appear here")}</section>
          </div>
          <div className="grid-2" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <section className="card">
              <div className="card-head"><h2>My checklists</h2>{more(myRuns.length, "/checklists?status=open&mine=1")}</div>
              {myRuns.length ? <table><tbody>{myRuns.slice(0, CAP).map(({ r, orgName }) => (
                <tr key={r.id}><td className="primary"><Link href={`/checklists/${r.id}`}>{r.name}</Link><div className="muted small">{orgName}</div></td>
                  <td className="nowrap small">{r.steps.filter((x) => x.done).length}/{r.steps.length}</td>
                  <td className="nowrap">{r.dueDate ? <ExpiryBadge date={r.dueDate} /> : null}</td></tr>
              ))}</tbody></table> : <Empty title="Nothing assigned to you" />}
            </section>
            <section className="card">
              <div className="card-head"><h2>Changes needing attention</h2>{more(upcoming.length, "/registers")}</div>
              {upcoming.length ? <table><tbody>{upcoming.slice(0, CAP).map(({ c, orgName }) => (
                <tr key={c.id}><td className="primary"><Link href={`/registers/${c.id}`}><span className="mono">{changeRef(c.ref)}</span> {c.title}</Link><div className="muted small">{orgName}{c.scheduledStart ? ` · ${fmtDateTime(c.scheduledStart)}` : ""}</div></td>
                  <td><span className={`badge ${CHANGE_STATUSES[c.status as ChangeStatus]?.tone ?? ""}`}>{CHANGE_STATUSES[c.status as ChangeStatus]?.label}</span></td></tr>
              ))}</tbody></table> : <Empty title="No changes awaiting approval or scheduled in the next 14 days" />}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
