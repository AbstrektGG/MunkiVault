import Link from "next/link";
import { asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { grants, groupMembers, groups } from "@/db/schema";
import { saveGroupAction } from "@/app/access-actions";
import { requireAdmin } from "@/lib/auth";
import { ActionForm, Submit } from "@/components/ui";
import { Empty, PageHead } from "@/components/server";

export const metadata = { title: "Groups" };

export default async function GroupsPage() {
  await requireAdmin();
  const rows = await db.select({
    g: groups,
    members: sql<number>`(select count(*) from ${groupMembers} where ${groupMembers.groupId} = ${groups.id})::int`,
    orgs: sql<number>`(select count(*) from ${grants} where ${grants.groupId} = ${groups.id})::int`,
  }).from(groups).orderBy(asc(groups.name));
  return (
    <div className="stack">
      <PageHead title="Groups" />
      <p className="muted">Put people in groups, then grant a group a role on each organization&apos;s Access tab. Changing someone&apos;s groups changes their access everywhere at once.</p>
      <section className="card">
        {rows.length ? (
          <div className="table-wrap"><table>
            <thead><tr><th>Group</th><th>Members</th><th>Organizations</th></tr></thead>
            <tbody>{rows.map(({ g, members, orgs }) => (
              <tr key={g.id}>
                <td className="primary"><Link href={`/admin/groups/${g.id}`}>{g.name}</Link>{g.description ? <div className="muted small">{g.description}</div> : null}</td>
                <td>{members}</td><td>{orgs}</td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <Empty title="No groups yet" />}
      </section>
      <section className="card card-body" style={{ maxWidth: 720 }}>
        <h2 style={{ marginBottom: 12 }}>New group</h2>
        <ActionForm action={saveGroupAction.bind(null, null)} resetOnOk>
          <div className="form-grid">
            <div><label htmlFor="name">Name *</label><input id="name" name="name" type="text" required maxLength={100} placeholder="Helpdesk" /></div>
            <div><label htmlFor="description">Description</label><input id="description" name="description" type="text" maxLength={200} /></div>
          </div>
          <div className="form-foot"><Submit>Create group</Submit></div>
        </ActionForm>
      </section>
    </div>
  );
}
