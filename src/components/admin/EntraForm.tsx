"use client";

import { startTransition, useActionState } from "react";
import { saveEntraAction, testEntraAction } from "@/app/integration-actions";
import { Message } from "../ui";

type Conn = { id: string; name: string; tenantId: string; clientId: string; orgId: string; folder: string; enabled: boolean } | null;

// Add or edit an Entra ID connection. Submitted by hand so Test connection does not clear what was typed.
export function EntraForm({ conn, orgs }: { conn: Conn; orgs: { id: string; name: string }[] }) {
  const [saved, save, saving] = useActionState(saveEntraAction.bind(null, conn?.id ?? null), null);
  const [tested, test, testing] = useActionState(testEntraAction, null);
  const p = conn ? `e-${conn.id.slice(0, 8)}-` : "e-new-";
  return (
    <form action={save} className="stack" style={{ gap: 12 }} onSubmit={(e) => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      const isTest = (e.nativeEvent as SubmitEvent).submitter?.dataset.test;
      startTransition(() => (isTest ? test : save)(data));
    }}>
      {conn ? <input type="hidden" name="id" value={conn.id} /> : null}
      <div className="form-grid">
        <div><label htmlFor={`${p}name`}>Name</label><input id={`${p}name`} name="name" type="text" maxLength={80} defaultValue={conn?.name} placeholder="Contoso tenant" required /></div>
        <div><label htmlFor={`${p}orgId`}>Keep entries in</label>
          <select id={`${p}orgId`} name="orgId" defaultValue={conn?.orgId ?? ""} required>
            <option value="" disabled>Choose an organization</option>
            {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select></div>
        <div><label htmlFor={`${p}tenantId`}>Directory (tenant) ID</label><input id={`${p}tenantId`} name="tenantId" type="text" className="mono" defaultValue={conn?.tenantId} placeholder="00000000-0000-0000-0000-000000000000" required /></div>
        <div><label htmlFor={`${p}clientId`}>Application (client) ID</label><input id={`${p}clientId`} name="clientId" type="text" className="mono" defaultValue={conn?.clientId} required /></div>
        <div><label htmlFor={`${p}secret`}>Client secret</label><input id={`${p}secret`} name="secret" type="password" autoComplete="new-password" placeholder={conn ? "Stored. Leave empty to keep it." : ""} /></div>
        <div><label htmlFor={`${p}folder`}>Folder</label><input id={`${p}folder`} name="folder" type="text" maxLength={100} defaultValue={conn?.folder ?? "Entra app registrations"} /><div className="help">Created at the top of the organization. Leave empty for no folder.</div></div>
      </div>
      <label className="check"><input type="checkbox" name="enabled" defaultChecked={conn?.enabled ?? true} />Sync every day</label>
      <div className="form-foot" style={{ marginTop: 0 }}>
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "Saving..." : conn ? "Save" : "Add connection"}</button>
        <button type="submit" formAction={test} data-test="1" className="btn" disabled={testing}>{testing ? "Testing..." : "Test connection"}</button>
      </div>
      {tested ? <Message state={tested} /> : null}
      {saved ? <Message state={saved} /> : null}
    </form>
  );
}
