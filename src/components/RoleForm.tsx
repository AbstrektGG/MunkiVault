"use client";

import Link from "next/link";
import { saveRoleAction } from "@/app/access-actions";
import { PERMISSIONS } from "@/lib/permissions";
import { ActionForm, Submit } from "./ui";

export function RoleForm({ role }: { role?: { id: string; name: string; description: string | null; permissions: string[] } }) {
  return (
    <ActionForm action={saveRoleAction.bind(null, role?.id ?? null)} className="card card-body" resetOnOk={!role}>
      <div className="form-grid">
        <div><label htmlFor="name">Role name *</label><input id="name" name="name" type="text" required maxLength={60} defaultValue={role?.name} placeholder="Edit without secrets" /></div>
        <div><label htmlFor="description">Description</label><input id="description" name="description" type="text" maxLength={200} defaultValue={role?.description ?? ""} /></div>
        <fieldset className="cred-source wide">
          <legend>Permissions</legend>
          <div className="stack" style={{ gap: 8 }}>
            {PERMISSIONS.map((p) => (
              <label key={p.key} className="check perm-check">
                <input type="checkbox" name="permissions" value={p.key} defaultChecked={role ? role.permissions.includes(p.key) : p.key === "view"} />
                <span><strong>{p.label}</strong><span className="muted small">{p.help}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      <div className="form-foot"><Submit>{role ? "Save role" : "Create role"}</Submit>{role ? <Link href="/admin/roles" className="btn btn-ghost">Back</Link> : null}</div>
    </ActionForm>
  );
}
