import { asc } from "drizzle-orm";
import { db } from "@/db";
import { checklistTemplates } from "@/db/schema";
import { startRunAction } from "@/app/procedures-actions";
import { requireUser } from "@/lib/auth";
import { activeUsers, sharedOrgsWithPerms } from "@/lib/procedures-server";
import { ActionForm, Submit } from "@/components/ui";
import { PageHead } from "@/components/server";

export const metadata = { title: "Start a checklist" };

export default async function StartRun({ searchParams }: { searchParams: Promise<{ template?: string; org?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const [templates, orgs, people] = await Promise.all([db.select().from(checklistTemplates).orderBy(asc(checklistTemplates.name)), sharedOrgsWithPerms(user), activeUsers()]);
  const editable = orgs.filter((o) => o.perms.includes("edit"));
  return (
    <div className="stack" style={{ maxWidth: 720 }}>
      <PageHead title="Start a checklist" crumbs={[["Checklists", "/checklists"]]} />
      {!templates.length ? <p className="alert alert-error">Create a checklist template first.</p> : !editable.length ? <p className="alert alert-error">You need Create and edit permission on an organization to start a checklist.</p> : (
        <ActionForm action={startRunAction} className="card card-body">
          <div className="form-grid">
            <div className="wide">
              <label htmlFor="templateId">Template *</label>
              <select id="templateId" name="templateId" required defaultValue={templates.some((t) => t.id === sp.template) ? sp.template : ""}>
                <option value="" disabled>Choose...</option>
                {templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.steps.length} steps)</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="orgId">Organization *</label>
              <select id="orgId" name="orgId" required defaultValue={editable.some((o) => o.id === sp.org) ? sp.org : ""}>
                <option value="" disabled>Choose...</option>
                {editable.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </div>
            <div><label htmlFor="name">Name</label><input id="name" name="name" type="text" maxLength={200} placeholder="Defaults to the template name" /></div>
            <div>
              <label htmlFor="assigneeId">Assigned to</label>
              <select id="assigneeId" name="assigneeId" defaultValue={user.id}>
                <option value="">Unassigned</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div><label htmlFor="dueDate">Due date</label><input id="dueDate" name="dueDate" type="date" /></div>
          </div>
          <div className="form-foot"><Submit>Start checklist</Submit></div>
        </ActionForm>
      )}
    </div>
  );
}
