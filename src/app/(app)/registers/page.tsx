import Link from "next/link";
import { and, desc, eq, ilike, inArray, or, type SQL } from "drizzle-orm";
import { Plus } from "lucide-react";
import { db } from "@/db";
import { changes, organizations, users } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { sharedOrgsWithPerms } from "@/lib/procedures-server";
import { CHANGE_CATEGORIES, CHANGE_RISKS, CHANGE_STATUSES, OPEN_CHANGE_STATUSES, changeRef, isChangeStatus, type ChangeStatus } from "@/lib/procedures";
import { fmtDateTime } from "@/lib/format";
import { Empty, PageHead } from "@/components/server";

export const metadata = { title: "Change register" };

const label = (list: readonly (readonly [string, string])[], v: string) => list.find(([k]) => k === v)?.[1] ?? v;

export default async function RegistersPage({ searchParams }: { searchParams: Promise<{ status?: string; org?: string; q?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const orgs = await sharedOrgsWithPerms(user);
  const orgIds = orgs.filter((o) => !sp.org || o.id === sp.org).map((o) => o.id);
  const view = sp.status === "all" || sp.status === "closed" || isChangeStatus(sp.status) ? sp.status : "open";
  const conds: SQL[] = [inArray(changes.orgId, orgIds.length ? orgIds : ["00000000-0000-0000-0000-000000000000"])];
  if (view === "open") conds.push(inArray(changes.status, OPEN_CHANGE_STATUSES));
  else if (view === "closed") conds.push(inArray(changes.status, ["completed", "failed", "rolled_back", "cancelled"]));
  else if (view !== "all") conds.push(eq(changes.status, view!));
  const q = String(sp.q ?? "").trim().slice(0, 100);
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    const refNum = Number(q.replace(/^chg-?/i, ""));
    conds.push(or(ilike(changes.title, like), ilike(changes.description, like), ilike(changes.requestedBy, like), ...(Number.isInteger(refNum) && refNum > 0 ? [eq(changes.ref, refNum)] : []))!);
  }
  const rows = await db.select({ c: changes, orgName: organizations.name, owner: users.name }).from(changes)
    .innerJoin(organizations, eq(organizations.id, changes.orgId)).leftJoin(users, eq(users.id, changes.ownerId))
    .where(and(...conds)).orderBy(desc(changes.ref)).limit(500);
  const canCreate = orgs.some((o) => o.perms.includes("edit"));
  const tab = (labelText: string, status: string) => (
    <Link key={status} href={`/registers?${new URLSearchParams({ status, ...(sp.org ? { org: sp.org } : {}), ...(q ? { q } : {}) })}`} className={`btn btn-sm ${view === status ? "btn-primary" : ""}`}>{labelText}</Link>
  );
  return (
    <div className="stack">
      <PageHead eyebrow="Documentation" title="Change register" sub="Planned changes per organization, from submission through approval to outcome.">
        {canCreate ? <Link href="/registers/new" className="btn btn-primary"><Plus size={15} />New change</Link> : null}
      </PageHead>
      <section className="card">
        <div className="card-head" style={{ flexWrap: "wrap" }}>
          <div className="row">{tab("Open", "open")}{tab("Awaiting approval", "submitted")}{tab("Closed", "closed")}{tab("All", "all")}</div>
          <form className="row">
            <input type="hidden" name="status" value={view} />
            <input type="search" name="q" defaultValue={q} placeholder="CHG-0001 or text" aria-label="Search changes" style={{ width: 190 }} />
            <select name="org" defaultValue={sp.org ?? ""} aria-label="Organization" style={{ width: 200 }}>
              <option value="">All organizations</option>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            <button className="btn btn-sm" type="submit">Filter</button>
          </form>
        </div>
        {rows.length ? (
          <div className="table-wrap"><table>
            <thead><tr><th>Ref</th><th>Change</th><th>Organization</th><th>Category</th><th>Risk</th><th>Scheduled</th><th>Owner</th><th>Status</th></tr></thead>
            <tbody>{rows.map(({ c, orgName, owner }) => (
              <tr key={c.id}>
                <td className="mono nowrap"><Link href={`/registers/${c.id}`}>{changeRef(c.ref)}</Link></td>
                <td className="primary"><Link href={`/registers/${c.id}`}>{c.title}</Link></td>
                <td>{orgName}</td>
                <td>{label(CHANGE_CATEGORIES, c.category).replace(" (pre-approved)", "")}</td>
                <td><span className={`badge ${c.risk === "high" ? "badge-expired" : c.risk === "medium" ? "badge-warning" : "badge-ok"}`}>{label(CHANGE_RISKS, c.risk)}</span></td>
                <td className="nowrap small">{c.scheduledStart ? fmtDateTime(c.scheduledStart) : <span className="muted">Not scheduled</span>}</td>
                <td>{owner ?? ""}</td>
                <td><span className={`badge ${CHANGE_STATUSES[c.status as ChangeStatus]?.tone ?? ""}`}>{CHANGE_STATUSES[c.status as ChangeStatus]?.label ?? c.status}</span></td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <Empty title="No changes here">{canCreate ? <p>Record planned work so others can review, approve and see what changed.</p> : null}</Empty>}
      </section>
    </div>
  );
}
