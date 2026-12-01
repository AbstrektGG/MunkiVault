import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { Check, Minus, Trash2, User, Users } from "lucide-react";
import { db } from "@/db";
import { grants, groupMembers, groups, roles, users } from "@/db/schema";
import { addGrantAction, changeGrantAction, removeGrantAction } from "@/app/access-actions";
import { requireOrg } from "@/lib/access";
import { PERMISSIONS, isPerm, type Perm } from "@/lib/permissions";
import { ActionForm, ConfirmButton, Submit } from "@/components/ui";

export default async function AccessPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const { org, user: me } = await requireOrg(orgId, "manage");
  if (org.ownerId) notFound();
  const [allUsers, allGroups, allRoles, rows, members] = await Promise.all([
    db.select().from(users).where(eq(users.disabled, false)).orderBy(asc(users.name)),
    db.select().from(groups).orderBy(asc(groups.name)),
    db.select().from(roles).orderBy(asc(roles.builtIn), asc(roles.name)),
    db.select({ g: grants, role: roles }).from(grants).innerJoin(roles, eq(roles.id, grants.roleId)).where(eq(grants.orgId, orgId)),
    db.select().from(groupMembers),
  ]);
  // Built-in roles from least to most access (their ids are in that order), then custom roles by name.
  const roleList = [...allRoles.filter((r) => r.builtIn).sort((a, b) => a.id.localeCompare(b.id)), ...allRoles.filter((r) => !r.builtIn)];
  const userById = new Map(allUsers.map((u) => [u.id, u]));
  const groupById = new Map(allGroups.map((g) => [g.id, g]));
  const membersOf = (gid: string) => members.filter((m) => m.groupId === gid).map((m) => m.userId);

  // Effective access: everyone who can open this organization and why.
  type Row = { id: string; name: string; email: string; admin: boolean; perms: Set<Perm>; via: string[] };
  const eff = new Map<string, Row>();
  const add = (uid: string, perms: string[], via: string) => {
    const u = userById.get(uid); if (!u || u.role === "admin") return;
    const row = eff.get(uid) ?? { id: uid, name: u.name, email: u.email, admin: false, perms: new Set<Perm>(), via: [] };
    perms.filter(isPerm).forEach((p) => row.perms.add(p)); row.via.push(via); eff.set(uid, row);
  };
  // Direct grants are listed before group grants so the explanation always reads the same way.
  for (const { g, role } of rows) if (g.userId) add(g.userId, role.permissions, `${role.name} (direct)`);
  for (const { g, role } of rows) if (g.groupId) for (const uid of membersOf(g.groupId)) add(uid, role.permissions, `${role.name} via ${groupById.get(g.groupId)?.name}`);
  const effective = [
    ...allUsers.filter((u) => u.role === "admin").map((u) => ({ id: u.id, name: u.name, email: u.email, admin: true, perms: new Set<Perm>(PERMISSIONS.map((p) => p.key)), via: ["Administrator"] })),
    ...[...eff.values()].filter((r) => r.perms.has("view")).sort((a, b) => a.name.localeCompare(b.name)),
  ];

  const grantRows = rows.map(({ g, role }) => ({
    id: g.id, role, isGroup: Boolean(g.groupId),
    name: g.groupId ? groupById.get(g.groupId)?.name ?? "Deleted group" : userById.get(g.userId!)?.name ?? "Deleted user",
    detail: g.groupId ? `${membersOf(g.groupId).length} member(s)` : userById.get(g.userId!)?.email ?? "",
    self: g.userId === me.id,
  })).sort((a, b) => Number(b.isGroup) - Number(a.isGroup) || a.name.localeCompare(b.name));

  const roleOptions = roleList.map((r) => <option key={r.id} value={r.id}>{r.name}{r.builtIn ? "" : " (custom)"}</option>);

  return (
    <div className="stack">
      <section className="card card-body">
        <h2 style={{ marginBottom: 4 }}>Grant access</h2>
        <p className="muted small" style={{ marginBottom: 12 }}>
          Give a person or a group a role in {org.name}. Someone in several groups gets everything those grants allow together.
          {me.role === "admin" ? <> Manage <Link href="/admin/groups">groups</Link> and <Link href="/admin/roles">roles</Link> under Administration.</> : null}
        </p>
        <ActionForm action={addGrantAction.bind(null, orgId)}>
          <div className="row" style={{ alignItems: "flex-end" }}>
            <div style={{ flex: 2, minWidth: 220 }}>
              <label htmlFor="principal">Person or group</label>
              <select id="principal" name="principal" required defaultValue="">
                <option value="" disabled>Choose...</option>
                {allGroups.length ? <optgroup label="Groups">{allGroups.map((g) => <option key={g.id} value={`group:${g.id}`}>{g.name} ({membersOf(g.id).length})</option>)}</optgroup> : null}
                <optgroup label="People">{allUsers.filter((u) => u.role !== "admin").map((u) => <option key={u.id} value={`user:${u.id}`}>{u.name} ({u.email})</option>)}</optgroup>
              </select>
            </div>
            <div style={{ flex: 1, minWidth: 180 }}>
              <label htmlFor="roleId">Role</label>
              <select id="roleId" name="roleId" required defaultValue={roleList[0]?.id}>{roleOptions}</select>
            </div>
            <Submit>Grant</Submit>
          </div>
        </ActionForm>
      </section>

      <section className="card">
        <div className="card-head"><h2>Granted access</h2><span className="muted small">Administrators always have full access</span></div>
        {grantRows.length ? (
          <div className="table-wrap"><table>
            <thead><tr><th>Who</th><th>Role</th><th /></tr></thead>
            <tbody>
              {grantRows.map((r) => (
                <tr key={r.id}>
                  <td className="primary"><span className="with-icon">{r.isGroup ? <Users size={15} className="ico ico-system" /> : <User size={15} className="ico ico-doc" />}{r.name}</span><div className="muted small">{r.isGroup ? "Group, " : ""}{r.detail}</div></td>
                  <td>
                    {r.self && me.role !== "admin" ? <span className="badge">{r.role.name}</span> : (
                      <ActionForm action={changeGrantAction.bind(null, orgId, r.id)}>
                        <div className="row">
                          <select name="roleId" defaultValue={r.role.id} aria-label={`Role for ${r.name}`} style={{ width: 200 }}>{roleOptions}</select>
                          <Submit className="btn btn-sm">Save</Submit>
                        </div>
                      </ActionForm>
                    )}
                  </td>
                  <td style={{ textAlign: "right" }}>
                    {r.self && me.role !== "admin" ? <span className="muted small">You</span> : (
                      <ConfirmButton className="btn btn-sm btn-danger" action={removeGrantAction.bind(null, orgId, r.id)} question={`Remove ${r.name}'s access to ${org.name}?`}>
                        <Trash2 size={13} />Remove
                      </ConfirmButton>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        ) : <div className="card-body muted">Only administrators can open {org.name}. Grant access above.</div>}
      </section>

      <section className="card">
        <div className="card-head"><h2>Effective access</h2><span className="muted small">Who can do what here, and through which grant</span></div>
        <div className="table-wrap"><table className="perm-table">
          <thead><tr><th>Person</th>{PERMISSIONS.map((p) => <th key={p.key} title={p.help}>{p.label}</th>)}<th>Through</th></tr></thead>
          <tbody>
            {effective.map((r) => (
              <tr key={r.id}>
                <td className="primary">{r.name}<div className="muted small">{r.email}</div></td>
                {PERMISSIONS.map((p) => <td key={p.key} className="perm-cell">{r.perms.has(p.key) ? <Check size={16} aria-label="Yes" className="yes" /> : <Minus size={16} aria-label="No" className="no" />}</td>)}
                <td className="muted small">{r.via.join("; ")}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </section>
    </div>
  );
}
