import Link from "next/link";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { ListChecks, Pencil, Plus, Trash2 } from "lucide-react";
import { db } from "@/db";
import { checklistRuns, checklistTemplates, organizations, users } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { sharedOrgsWithPerms } from "@/lib/procedures-server";
import { RUN_STATUSES, type RunStatus } from "@/lib/procedures";
import { fmtDate } from "@/lib/format";
import { Empty, ExpiryBadge, PageHead } from "@/components/server";
import { ConfirmButton } from "@/components/ui";
import { deleteTemplateAction } from "@/app/procedures-actions";

export const metadata = { title: "Checklists" };

export default async function ChecklistsPage({ searchParams }: { searchParams: Promise<{ status?: string; org?: string; mine?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const status = (sp.status && sp.status in RUN_STATUSES) || sp.status === "all" ? sp.status : "open";
  const orgs = await sharedOrgsWithPerms(user);
  const orgIds = orgs.filter((o) => !sp.org || o.id === sp.org).map((o) => o.id);
  const conds = [inArray(checklistRuns.orgId, orgIds.length ? orgIds : ["00000000-0000-0000-0000-000000000000"])];
  if (status !== "all") conds.push(eq(checklistRuns.status, status!));
  if (sp.mine) conds.push(eq(checklistRuns.assigneeId, user.id));
  const [runs, templates] = await Promise.all([
    db.select({ run: checklistRuns, orgName: organizations.name, assignee: users.name }).from(checklistRuns)
      .innerJoin(organizations, eq(organizations.id, checklistRuns.orgId)).leftJoin(users, eq(users.id, checklistRuns.assigneeId))
      .where(and(...conds)).orderBy(asc(checklistRuns.dueDate), desc(checklistRuns.createdAt)).limit(300),
    db.select().from(checklistTemplates).orderBy(asc(checklistTemplates.name)),
  ]);
  const canStart = orgs.some((o) => o.perms.includes("edit"));
  const tab = (label: string, q: Record<string, string>) => {
    const href = `/checklists?${new URLSearchParams({ ...(sp.org ? { org: sp.org } : {}), ...q })}`;
    const active = (q.status ?? "open") === status && Boolean(q.mine) === Boolean(sp.mine);
    return <Link key={label} href={href} className={`btn btn-sm ${active ? "btn-primary" : ""}`}>{label}</Link>;
  };
  return (
    <div className="stack">
      <PageHead eyebrow="Documentation" title="Checklists" sub="Reusable templates for repeatable work, and the runs in progress.">
        {canStart ? <Link href="/checklists/new" className="btn btn-primary"><Plus size={15} />Start a checklist</Link> : null}
      </PageHead>
      <section className="card">
        <div className="card-head">
          <div className="row">{tab("In progress", { status: "open" })}{tab("Assigned to me", { status: "open", mine: "1" })}{tab("Completed", { status: "completed" })}{tab("All", { status: "all" })}</div>
          <form className="row">
            <input type="hidden" name="status" value={status} />
            <select name="org" defaultValue={sp.org ?? ""} aria-label="Organization" style={{ width: 220 }}>
              <option value="">All organizations</option>
              {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            <button className="btn btn-sm" type="submit">Filter</button>
          </form>
        </div>
        {runs.length ? (
          <div className="table-wrap"><table>
            <thead><tr><th>Checklist</th><th>Organization</th><th>Progress</th><th>Assigned to</th><th>Due</th><th>Status</th></tr></thead>
            <tbody>{runs.map(({ run, orgName, assignee }) => {
              const done = run.steps.filter((s) => s.done).length;
              return (
                <tr key={run.id}>
                  <td className="primary"><Link href={`/checklists/${run.id}`} className="with-icon"><ListChecks size={15} className="ico ico-system" />{run.name}</Link></td>
                  <td>{orgName}</td>
                  <td className="nowrap"><span className="mini-progress"><span style={{ width: `${run.steps.length ? (done / run.steps.length) * 100 : 0}%` }} /></span> {done}/{run.steps.length}</td>
                  <td>{assignee ?? <span className="muted">Unassigned</span>}</td>
                  <td className="nowrap">{run.dueDate ? <>{fmtDate(run.dueDate)} {run.status === "open" ? <ExpiryBadge date={run.dueDate} /> : null}</> : ""}</td>
                  <td><span className={`badge ${RUN_STATUSES[run.status as RunStatus]?.tone ?? ""}`}>{RUN_STATUSES[run.status as RunStatus]?.label ?? run.status}</span></td>
                </tr>
              );
            })}</tbody>
          </table></div>
        ) : <Empty title="No checklists here">{canStart ? <p>Start one from a template, for example for a new starter or monthly patching.</p> : null}</Empty>}
      </section>
      <section className="card">
        <div className="card-head"><h2>Templates</h2><Link href="/checklists/templates/new" className="btn btn-sm"><Plus size={14} />New template</Link></div>
        {templates.length ? (
          <table><tbody>{templates.map((t) => (
            <tr key={t.id}>
              <td className="primary"><Link href={`/checklists/templates/${t.id}`}>{t.name}</Link>{t.description ? <div className="muted small">{t.description}</div> : null}</td>
              <td className="muted">{t.steps.length} step{t.steps.length === 1 ? "" : "s"}</td>
              <td style={{ textAlign: "right" }}>
                <div className="row" style={{ justifyContent: "flex-end" }}>
                  {canStart ? <Link className="btn btn-sm" href={`/checklists/new?template=${t.id}`}>Start</Link> : null}
                  {/* The same rule as the template page: whoever created it, or an administrator. */}
                  {t.createdBy === user.id || user.role === "admin" ? (
                    <>
                      <Link className="btn btn-sm" href={`/checklists/templates/${t.id}`}><Pencil size={13} />Edit</Link>
                      <ConfirmButton action={deleteTemplateAction.bind(null, t.id)} question={`Delete the template "${t.name}"? Checklists already started from it keep their steps.`}
                        className="btn btn-sm btn-danger"><Trash2 size={13} />Delete</ConfirmButton>
                    </>
                  ) : null}
                </div>
              </td>
            </tr>
          ))}</tbody></table>
        ) : <Empty title="No templates yet"><p>Create one for any process you repeat.</p></Empty>}
      </section>
    </div>
  );
}
