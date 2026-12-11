import Link from "next/link";
import { BackLink } from "@/components/BackLink";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { grants, groupMembers, groups, organizations, roles, users } from "@/db/schema";
import { deleteGroupAction, saveGroupAction, setGroupMembersAction } from "@/app/access-actions";
import { requireAdmin } from "@/lib/auth";
import { isUuid } from "@/lib/access";
import { ActionForm, ConfirmButton, Submit } from "@/components/ui";

export default async function GroupPage({ params }: { params: Promise<{ groupId: string }> }) {
  await requireAdmin();
  const { groupId } = await params;
  if (!isUuid(groupId)) notFound();
  const [group] = await db.select().from(groups).where(eq(groups.id, groupId)).limit(1);
  if (!group) notFound();
  const [allUsers, members, access] = await Promise.all([
    db.select().from(users).orderBy(asc(users.name)),
    db.select().from(groupMembers).where(eq(groupMembers.groupId, groupId)),
    db.select({ org: organizations, role: roles }).from(grants).innerJoin(organizations, eq(organizations.id, grants.orgId))
      .innerJoin(roles, eq(roles.id, grants.roleId)).where(eq(grants.groupId, groupId)).orderBy(asc(organizations.name)),
  ]);
  const memberIds = new Set(members.map((m) => m.userId));
  return (
    <div className="stack" style={{ maxWidth: 860 }}>
      <div><BackLink href="/admin/groups" label="Groups" /><div className="crumbs"><Link href="/admin/groups">Groups</Link></div><h2 style={{ fontSize: 19 }}>{group.name}</h2></div>
      <section className="card card-body">
        <ActionForm action={saveGroupAction.bind(null, groupId)}>
          <div className="form-grid">
            <div><label htmlFor="name">Name *</label><input id="name" name="name" type="text" required maxLength={100} defaultValue={group.name} /></div>
            <div><label htmlFor="description">Description</label><input id="description" name="description" type="text" maxLength={200} defaultValue={group.description ?? ""} /></div>
          </div>
          <div className="form-foot"><Submit>Save</Submit></div>
        </ActionForm>
      </section>
      <section className="card card-body">
        <h2 style={{ marginBottom: 10 }}>Members</h2>
        <ActionForm action={setGroupMembersAction.bind(null, groupId)}>
          <div className="member-grid">
            {allUsers.map((u) => (
              <label key={u.id} className="check">
                <input type="checkbox" name="userIds" value={u.id} defaultChecked={memberIds.has(u.id)} />
                <span>{u.name} <span className="muted small">{u.email}{u.role === "admin" ? " (administrator)" : ""}{u.disabled ? " (disabled)" : ""}</span></span>
              </label>
            ))}
          </div>
          <div className="form-foot"><Submit>Save members</Submit></div>
        </ActionForm>
      </section>
      <section className="card">
        <div className="card-head"><h2>Access</h2><span className="muted small">Change it on each organization&apos;s Access tab</span></div>
        {access.length ? (
          <table><tbody>{access.map(({ org, role }) => (
            <tr key={org.id}><td className="primary"><Link href={`/orgs/${org.id}/access`}>{org.name}</Link></td><td>{role.name}</td></tr>
          ))}</tbody></table>
        ) : <div className="card-body muted">This group has no access to any organization yet.</div>}
      </section>
      <section className="card card-body">
        <h2>Delete group</h2>
        <p className="muted" style={{ margin: "6px 0 12px" }}>Removes the group and the access it grants. Its members keep any access granted to them directly or through other groups.</p>
        <ConfirmButton action={deleteGroupAction.bind(null, groupId)}
          question={`Delete the group "${group.name}"?`}>Delete group</ConfirmButton>
      </section>
    </div>
  );
}
