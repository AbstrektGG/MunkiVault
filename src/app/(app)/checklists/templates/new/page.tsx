import { requireUser } from "@/lib/auth";
import { TemplateForm } from "@/components/procedures/TemplateForm";
import { PageHead } from "@/components/server";

export const metadata = { title: "New checklist template" };

export default async function NewTemplate() {
  await requireUser();
  return <div className="stack" style={{ maxWidth: 900 }}><PageHead title="New checklist template" crumbs={[["Checklists", "/checklists"]]} /><TemplateForm /></div>;
}
