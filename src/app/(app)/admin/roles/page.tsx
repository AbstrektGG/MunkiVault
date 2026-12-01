import Link from "next/link";
import { asc, eq, sql } from "drizzle-orm";
import { Check, Minus } from "lucide-react";
import { db } from "@/db";
import { grants, roles } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { RoleForm } from "@/components/RoleForm";
import { PageHead } from "@/components/server";

export const metadata = { title: "Roles" };

export default async function RolesPage() {
  await requireAdmin();
  const rows = await db.select({ role: roles, uses: sql<number>`count(${grants.id})::int` }).from(roles)
    .leftJoin(grants, eq(grants.roleId, roles.id)).groupBy(roles.id).orderBy(asc(roles.builtIn), asc(roles.name));
  const list = [...rows.filter((r) => r.role.builtIn).sort((a, b) => a.role.id.localeCompare(b.role.id)), ...rows.filter((r) => !r.role.builtIn)];
  return (
    <div className="stack">
      <PageHead title="Roles" />
      <p className="muted">A role is a set of permissions. Grant a role to a person or a group on an organization&apos;s Access tab. The four built-in roles cannot be changed; create your own for anything else.</p>
      <section className="card">
        <div className="table-wrap"><table className="perm-table">
          <thead><tr><th>Role</th>{PERMISSIONS.map((p) => <th key={p.key} title={p.help}>{p.label}</th>)}<th>Granted</th></tr></thead>
          <tbody>
            {list.map(({ role, uses }) => (
              <tr key={role.id}>
                <td className="primary">
                  {role.builtIn ? role.name : <Link href={`/admin/roles/${role.id}`}>{role.name}</Link>}
                  {role.builtIn ? <span className="badge" style={{ marginLeft: 6 }}>Built-in</span> : null}
                  {role.description ? <div className="muted small">{role.description}</div> : null}
                </td>
                {PERMISSIONS.map((p) => <td key={p.key} className="perm-cell">{role.permissions.includes(p.key) ? <Check size={16} className="yes" aria-label="Yes" /> : <Minus size={16} className="no" aria-label="No" />}</td>)}
                <td className="muted small nowrap">{uses} place{uses === 1 ? "" : "s"}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </section>
      <section style={{ maxWidth: 820 }}>
        <h2 style={{ marginBottom: 10 }}>New role</h2>
        <RoleForm />
      </section>
    </div>
  );
}
