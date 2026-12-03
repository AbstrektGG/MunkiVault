import Link from "next/link";
import { BackLink } from "@/components/BackLink";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { grants, roles } from "@/db/schema";
import { deleteRoleAction } from "@/app/access-actions";
import { requireAdmin } from "@/lib/auth";
import { isUuid } from "@/lib/access";
import { RoleForm } from "@/components/RoleForm";
import { ConfirmButton } from "@/components/ui";

export default async function RolePage({ params }: { params: Promise<{ roleId: string }> }) {
  await requireAdmin();
  const { roleId } = await params;
  if (!isUuid(roleId)) notFound();
  const [role] = await db.select().from(roles).where(eq(roles.id, roleId)).limit(1);
  if (!role || role.builtIn) notFound();
  const uses = await db.$count(grants, eq(grants.roleId, roleId));
  return (
    <div className="stack" style={{ maxWidth: 820 }}>
      <div><BackLink href="/admin/roles" label="Roles" /><div className="crumbs"><Link href="/admin/roles">Roles</Link></div><h2 style={{ fontSize: 19 }}>{role.name}</h2></div>
      <RoleForm role={role} />
      <section className="card card-body">
        <h2>Delete role</h2>
        <p className="muted" style={{ margin: "6px 0 12px" }}>{uses ? `Granted in ${uses} place${uses === 1 ? "" : "s"}. Change those grants first.` : "Not granted anywhere."}</p>
        {!uses ? <ConfirmButton action={deleteRoleAction.bind(null, roleId)} question={`Delete the role "${role.name}"?`}>Delete role</ConfirmButton> : null}
      </section>
    </div>
  );
}
