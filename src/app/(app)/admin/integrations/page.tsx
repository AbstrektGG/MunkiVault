import Link from "next/link";
import { asc, isNull } from "drizzle-orm";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { entraConnections } from "@/lib/settings";
import { deleteEntraAction, syncEntraAction } from "@/app/integration-actions";
import { ActionForm, ConfirmButton, Submit } from "@/components/ui";
import { EntraForm } from "@/components/admin/EntraForm";
import { LocalTime } from "@/components/LocalTime";
import { Fold } from "@/components/Fold";

export const metadata = { title: "Integrations" };

export default async function IntegrationsPage() {
  await requireAdmin();
  const [conns, orgs] = await Promise.all([
    entraConnections(),
    db.select({ id: organizations.id, name: organizations.name }).from(organizations).where(isNull(organizations.ownerId)).orderBy(asc(organizations.name)),
  ]);
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));

  return (
    <div className="stack" style={{ maxWidth: 980 }}>
      {/* ---------- Entra ID ---------- */}
      <section className="card card-body" id="entra">
        <h2>Microsoft Entra ID app registrations</h2>
        <p className="muted" style={{ margin: "4px 0 10px" }}>
          Keeps an Azure service principal entry for every app registration that has a client secret or certificate, with the next expiry date, so they show on
          the dashboard's expirations and the daily summary. Add one connection per tenant. Syncs daily. Secret values are never read; any you store yourself are kept.
        </p>
        <details className="fold">
          <summary>How to set up the app registration</summary>
          <ol>
            <li>In the Entra admin centre, App registrations, New registration (single tenant, no redirect URI).</li>
            <li>API permissions, Add a permission, Microsoft Graph, Application permissions, <span className="mono">Application.Read.All</span>. Then Grant admin consent.</li>
            <li>Certificates and secrets, New client secret. Copy the value (not the ID).</li>
            <li>Copy the Directory (tenant) ID and Application (client) ID from Overview.</li>
          </ol>
          <p className="muted small">Set a reminder for this secret too: once synced, it shows up in MunkiVault like the others.</p>
        </details>
        {conns.length ? (
          <div className="table-wrap" style={{ marginTop: 12 }}><table>
            <thead><tr><th>Connection</th><th>Organization</th><th>Last sync</th><th /></tr></thead>
            <tbody>{conns.map((c) => (
              <tr key={c.id}>
                <td className="primary">{c.name}{c.enabled ? null : <span className="badge" style={{ marginLeft: 6 }}>Paused</span>}<div className="muted small mono">{c.tenantId}</div></td>
                <td>{orgName.has(c.orgId) ? <Link href={`/orgs/${c.orgId}`}>{orgName.get(c.orgId)}</Link> : <span className="text-danger">Deleted</span>}</td>
                <td className="small">{c.lastSyncAt ? <LocalTime iso={c.lastSyncAt} /> : "Never"}
                  {c.lastError ? <div className="text-danger">{c.lastError}</div> : c.lastResult ? <div className="muted">{c.lastResult}</div> : null}</td>
                <td className="nowrap">
                  <div className="row" style={{ justifyContent: "flex-end" }}>
                    <ActionForm action={syncEntraAction.bind(null, c.id)}><Submit className="btn btn-sm">Sync now</Submit></ActionForm>
                    <ConfirmButton action={deleteEntraAction.bind(null, c.id)} question={`Remove the connection "${c.name}"? Entries it created stay.`} className="btn btn-sm btn-danger">Remove</ConfirmButton>
                  </div>
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : null}
        {conns.map((c) => (
          <Fold key={c.id} summary={`Edit ${c.name}`}><EntraForm conn={c} orgs={orgs} /></Fold>
        ))}
        <Fold summary="Add a connection" initiallyOpen={!conns.length}>
          {orgs.length ? <EntraForm conn={null} orgs={orgs} /> : <p className="muted">Create an organization first.</p>}
        </Fold>
      </section>

      {/* ---------- Imports ---------- */}
      <section className="card card-body" id="imports">
        <h2>Import</h2>
        <p className="muted" style={{ margin: "4px 0 10px" }}>Bring entries in from Keeper or Bitwarden (and Vaultwarden), from their JSON or CSV exports, keeping folders. Anyone who can edit a vault can import into it, including their own.</p>
        <div className="row">
          <Link href="/import?from=keeper" className="btn">Import from Keeper</Link>
          <Link href="/import?from=bitwarden" className="btn">Import from Bitwarden</Link>
        </div>
      </section>
    </div>
  );
}
