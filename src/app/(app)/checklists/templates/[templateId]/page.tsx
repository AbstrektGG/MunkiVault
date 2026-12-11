import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { checklistTemplates, users } from "@/db/schema";
import { deleteTemplateAction } from "@/app/procedures-actions";
import { requireUser } from "@/lib/auth";
import { isUuid } from "@/lib/access";
import { fmtDateTime } from "@/lib/format";
import { TemplateForm } from "@/components/procedures/TemplateForm";
import { ConfirmButton } from "@/components/ui";
import { PageHead } from "@/components/server";

export default async function TemplatePage({ params }: { params: Promise<{ templateId: string }> }) {
  const user = await requireUser();
  const { templateId } = await params;
  if (!isUuid(templateId)) notFound();
  const [row] = await db.select({ t: checklistTemplates, author: users.name }).from(checklistTemplates)
    .leftJoin(users, eq(users.id, checklistTemplates.createdBy)).where(eq(checklistTemplates.id, templateId)).limit(1);
  if (!row) notFound();
  const { t, author } = row;
  const canEdit = t.createdBy === user.id || user.role === "admin";
  return (
    <div className="stack" style={{ maxWidth: 900 }}>
      <PageHead title={t.name} crumbs={[["Checklists", "/checklists"]]}>
        <Link href={`/checklists/new?template=${t.id}`} className="btn btn-primary">Start this checklist</Link>
      </PageHead>
      <p className="muted small">Created by {author ?? "a removed user"}. Last changed {fmtDateTime(t.updatedAt)}. Changing a template does not affect checklists already started.</p>
      {canEdit ? <><h2 className="sub-head" style={{ margin: "4px 0 -4px" }}>Edit template</h2><TemplateForm template={t} /></> : (
        <section className="card card-body">
          {t.description ? <p style={{ marginBottom: 10 }}>{t.description}</p> : null}
          <ol className="template-view">{t.steps.map((s) => <li key={s.id}>{s.text}{s.notes ? <div className="muted small">{s.notes}</div> : null}</li>)}</ol>
          <p className="muted small" style={{ marginTop: 10 }}>Only the person who created this template, or an administrator, can change it.</p>
        </section>
      )}
      {canEdit ? (
        <section className="card card-body">
          <h2>Delete template</h2>
          <p className="muted" style={{ margin: "6px 0 12px" }}>Checklists already started from it keep their steps.</p>
          <ConfirmButton action={deleteTemplateAction.bind(null, t.id)} question={`Delete the template "${t.name}"?`}>Delete template</ConfirmButton>
        </section>
      ) : null}
    </div>
  );
}
