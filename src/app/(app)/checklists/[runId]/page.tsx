import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, desc, eq } from "drizzle-orm";
import { CheckCheck, RotateCcw, Trash2, XCircle } from "lucide-react";
import { db } from "@/db";
import { assets, auditLog, checklistRuns, checklistTemplates, users } from "@/db/schema";
import { addStepAction, deleteRunAction, setRunStatusAction, updateRunDetailsAction } from "@/app/procedures-actions";
import { has, isUuid, requireOrg } from "@/lib/access";
import { RUN_STATUSES, type RunStatus } from "@/lib/procedures";
import { activeUsers } from "@/lib/procedures-server";
import { fmtDateTime } from "@/lib/format";
import { RunSteps } from "@/components/procedures/RunSteps";
import { ActionForm, ConfirmButton, Submit } from "@/components/ui";
import { PageHead } from "@/components/server";

export default async function RunPage({ params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  if (!isUuid(runId)) notFound();
  const [run] = await db.select().from(checklistRuns).where(eq(checklistRuns.id, runId)).limit(1);
  if (!run) notFound();
  const { org, perms } = await requireOrg(run.orgId);
  const canEdit = has(perms, "edit");
  const [people, orgAssets, [tpl], [creator], history] = await Promise.all([
    activeUsers(),
    db.select({ id: assets.id, name: assets.name }).from(assets).where(eq(assets.orgId, run.orgId)).orderBy(asc(assets.name)),
    run.templateId ? db.select({ id: checklistTemplates.id, name: checklistTemplates.name }).from(checklistTemplates).where(eq(checklistTemplates.id, run.templateId)) : Promise.resolve([]),
    run.createdBy ? db.select({ name: users.name }).from(users).where(eq(users.id, run.createdBy)) : Promise.resolve([]),
    db.select().from(auditLog).where(eq(auditLog.entityId, runId)).orderBy(desc(auditLog.createdAt)).limit(50),
  ]);
  const open = run.status === "open";
  const remaining = run.steps.filter((s) => !s.done).length;
  return (
    <div className="stack" style={{ maxWidth: 980 }}>
      <PageHead title={<>{run.name} <span className={`badge ${RUN_STATUSES[run.status as RunStatus]?.tone ?? ""}`} style={{ verticalAlign: "middle" }}>{RUN_STATUSES[run.status as RunStatus]?.label}</span></>}
        crumbs={[["Checklists", "/checklists"]]}>
        {canEdit && open ? (
          remaining ? <span className="muted small">{remaining} step{remaining === 1 ? "" : "s"} left</span>
            : <ConfirmButton className="btn btn-primary" action={setRunStatusAction.bind(null, runId, "completed")} question="Mark this checklist completed?"><CheckCheck size={14} />Complete</ConfirmButton>
        ) : null}
        {canEdit && open ? <ConfirmButton className="btn" action={setRunStatusAction.bind(null, runId, "cancelled")} question="Cancel this checklist?"><XCircle size={14} />Cancel</ConfirmButton> : null}
        {canEdit && !open ? <ConfirmButton className="btn" action={setRunStatusAction.bind(null, runId, "open")} question="Reopen this checklist?"><RotateCcw size={14} />Reopen</ConfirmButton> : null}
        {has(perms, "delete") ? <ConfirmButton action={deleteRunAction.bind(null, runId)} question={`Delete "${run.name}" and its record?`}><Trash2 size={14} />Delete</ConfirmButton> : null}
      </PageHead>
      <p className="muted small">
        <Link href={`/orgs/${org.id}`}>{org.name}</Link>
        {tpl ? <> · from template <Link href={`/checklists/templates/${tpl.id}`}>{tpl.name}</Link></> : null}
        {" "}· started {fmtDateTime(run.createdAt)}{creator ? ` by ${creator.name}` : ""}{run.completedAt ? ` · completed ${fmtDateTime(run.completedAt)}` : ""}
      </p>
      <div className="grid-2">
        <section className="card card-body">
          <RunSteps runId={runId} initial={run.steps} canEdit={canEdit && open} />
          {canEdit && open ? (
            <ActionForm action={addStepAction.bind(null, runId)} resetOnOk>
              <div className="row" style={{ marginTop: 12 }}>
                <input name="text" type="text" placeholder="Add a step to this checklist only" maxLength={500} aria-label="New step" style={{ flex: 1 }} />
                <Submit className="btn btn-sm">Add step</Submit>
              </div>
            </ActionForm>
          ) : null}
        </section>
        <div className="stack">
          <section className="card card-body">
            <h2 style={{ marginBottom: 10 }}>Details</h2>
            <ActionForm action={updateRunDetailsAction.bind(null, runId)}>
              <fieldset disabled={!canEdit} className="plain-fieldset stack" style={{ gap: 10 }}>
                <div>
                  <label htmlFor="assigneeId">Assigned to</label>
                  <select id="assigneeId" name="assigneeId" defaultValue={run.assigneeId ?? ""}>
                    <option value="">Unassigned</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
                <div><label htmlFor="dueDate">Due date</label><input id="dueDate" name="dueDate" type="date" defaultValue={run.dueDate ?? ""} /></div>
                <div>
                  <label htmlFor="assetId">Related system</label>
                  <select id="assetId" name="assetId" defaultValue={run.assetId ?? ""}>
                    <option value="">None</option>{orgAssets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                  {run.assetId ? <div className="help"><Link href={`/orgs/${org.id}/assets/${run.assetId}`}>Open system</Link></div> : null}
                </div>
                {canEdit ? <div><Submit className="btn btn-sm">Save details</Submit></div> : null}
              </fieldset>
            </ActionForm>
          </section>
          <section className="card">
            <div className="card-head"><h2>Activity</h2></div>
            <ul className="timeline">
              {history.map((h) => <li key={h.id}><span className="muted small">{fmtDateTime(h.createdAt)}</span><div>{h.actor}: {h.action.replace("checklist.", "").replace(/_/g, " ")}{h.detail?.includes(": ") ? ` - ${h.detail.split(": ").slice(1).join(": ")}` : ""}</div></li>)}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
