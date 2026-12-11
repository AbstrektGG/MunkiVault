import { asc, isNull } from "drizzle-orm";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { keyStatus, listApiKeys, SCOPES } from "@/lib/api-keys";
import { revokeApiKeyAction } from "@/app/api-key-actions";
import { ApiKeyForm } from "@/components/admin/ApiKeyForm";
import { ConfirmButton } from "@/components/ui";
import { LocalTime } from "@/components/LocalTime";
import { Fold } from "@/components/Fold";
import { BASE_PATH, withBase } from "@/lib/base-path";

export const metadata = { title: "API keys" };

export default async function ApiKeysPage() {
  await requireAdmin();
  const [keys, orgs] = await Promise.all([
    listApiKeys(),
    db.select({ id: organizations.id, name: organizations.name }).from(organizations).where(isNull(organizations.ownerId)).orderBy(asc(organizations.name)),
  ]);
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));
  const app = (process.env.APP_URL ?? "https://munkivault.example.com").replace(/\/$/, "");
  const base = BASE_PATH && !app.endsWith(BASE_PATH) ? app + BASE_PATH : app;
  const active = keys.filter((k) => keyStatus(k.key, { disabled: k.ownerDisabled, role: k.ownerRole }) === "active");
  const inactive = keys.filter((k) => !active.includes(k));

  const table = (rows: typeof keys) => (
    <table>
      <thead><tr><th>Name</th><th>Permissions</th><th>Organizations</th><th>Created by</th><th>Last used</th><th>Expires</th><th /></tr></thead>
      <tbody>{rows.map(({ key: k, ownerName, ownerDisabled, ownerRole }) => {
        const status = keyStatus(k, { disabled: ownerDisabled, role: ownerRole });
        return (
          <tr key={k.id}>
            <td className="primary">{k.name}<div className="muted small mono">{k.prefix}...</div></td>
            <td>{k.scopes.map((s) => <span key={s} className={`badge${s === "secrets" ? " badge-warning" : ""}`}>{s}</span>)}</td>
            <td className="small">{k.orgIds ? k.orgIds.map((id) => orgName.get(id) ?? "(deleted)").join(", ") : "All"}</td>
            <td className="small">{ownerName}<div className="muted small"><LocalTime iso={k.createdAt.toISOString()} withTime={false} /></div></td>
            <td className="small">{k.lastUsedAt ? <><LocalTime iso={k.lastUsedAt.toISOString()} /><div className="muted small mono">{k.lastUsedIp}</div></> : <span className="muted">Never</span>}</td>
            <td className="small">{status !== "active" ? <span className="badge badge-danger">{status}</span> : k.expiresAt ? <LocalTime iso={k.expiresAt.toISOString()} withTime={false} /> : "Never"}</td>
            <td style={{ textAlign: "right" }}>{k.revokedAt ? null : (
              <ConfirmButton action={revokeApiKeyAction.bind(null, k.id)} question={`Revoke "${k.name}"? Anything using it stops working immediately.`} className="btn btn-sm btn-danger">Revoke</ConfirmButton>
            )}</td>
          </tr>
        );
      })}</tbody>
    </table>
  );

  return (
    <div className="stack" style={{ maxWidth: 1100 }}>
      <section className="card card-body">
        <h2>Create an API key</h2>
        <p className="muted" style={{ margin: "4px 0 14px" }}>
          Keys let scripts and other tools (RMM, PSA, PowerShell, n8n) read and update MunkiVault over its REST API. A key acts as you, limited to the permissions
          and organizations chosen here, and stops working if you are disabled or are no longer an administrator. Personal vaults are never reachable.
          Everything a key does is in the audit log with its name.
        </p>
        <ApiKeyForm scopes={SCOPES} orgs={orgs} base={base} />
      </section>

      <section className="card">
        <div className="card-head"><h2>Keys</h2><span className="muted small">{active.length} active</span></div>
        {active.length ? table(active) : <div className="card-body muted">No active keys.</div>}
        {inactive.length ? (
          <div className="card-body" style={{ paddingTop: 0 }}>
            <Fold summary={`Revoked and expired (${inactive.length})`}>{table(inactive)}</Fold>
          </div>
        ) : null}
      </section>

      <section className="card card-body api-docs">
        <h2>Using the API</h2>
        <p className="muted">The full description is at <a href={withBase("/api/v1/openapi.json")} target="_blank" rel="noopener"><code>/api/v1/openapi.json</code></a> (OpenAPI 3.1: import it into Postman, Bruno or an n8n HTTP node). The main endpoints, under <code>{base}/api/v1</code>:</p>
        <table className="small">
          <tbody>
            {[
              ["GET", "/me", "The key and the account it acts as"],
              ["GET, POST", "/organizations", "List (q, limit, offset) or create organizations"],
              ["GET", "/organizations/{org}", "One organization with entry counts"],
              ["GET, POST, PATCH, DELETE", "/organizations/{org}/folders[/{id}]", "Folders, with their full path"],
              ["GET, POST", "/organizations/{org}/{kind}", "List (q, folder_id, type, updated_since) or create entries. Kinds: assets (systems), credentials, certificates, documents, otp, items"],
              ["GET, PATCH, DELETE", "/organizations/{org}/{kind}/{id}", "One entry. ?include_secrets=true needs the Secrets permission and is audited"],
              ["GET", "/organizations/{org}/{kind}/{id}/otp", "Current one-time code"],
              ["GET, POST, PATCH, DELETE", "/organizations/{org}/{kind}/{id}/notes[/{id}]", "The entry's Markdown notes"],
              ["GET", "/expirations?days=30", "What is expired or due"],
            ].map(([m, path, what]) => <tr key={path}><td className="nowrap mono">{m}</td><td className="mono">{path}</td><td>{what}</td></tr>)}
          </tbody>
        </table>
        <h3>PowerShell</h3>
        <pre className="mono small example">{`$h   = @{ Authorization = "Bearer $env:MUNKIVAULT_KEY" }
$api = "${base}/api/v1"
$org = (Invoke-RestMethod "$api/organizations?q=Contoso" -Headers $h).data[0]

# Create a server, then keep its installed applications in a note
$srv = Invoke-RestMethod "$api/organizations/$($org.id)/assets" -Method Post -Headers $h -ContentType "application/json" -Body (@{
  name = $env:COMPUTERNAME; type = "server"; hostname = "$env:COMPUTERNAME.contoso.local"; protocol = "rdp"
} | ConvertTo-Json)
$apps = Get-Package | Sort-Object Name | ForEach-Object { "| $($_.Name) | $($_.Version) |" }
Invoke-RestMethod "$api/organizations/$($org.id)/assets/$($srv.id)/notes" -Method Post -Headers $h -ContentType "application/json" -Body (@{
  title = "Installed applications"; content = "| Application | Version |\`n|---|---|\`n" + ($apps -join "\`n")
} | ConvertTo-Json)`}</pre>
        <h3>curl</h3>
        <pre className="mono small example">{`curl -H "Authorization: Bearer $MUNKIVAULT_KEY" "${base}/api/v1/expirations?days=60"

curl -X PATCH -H "Authorization: Bearer $MUNKIVAULT_KEY" -H "Content-Type: application/json" \\
  -d '{"password":"N3w-Passw0rd!","version":3}' \\
  "${base}/api/v1/organizations/<org>/credentials/<id>"`}</pre>
        <p className="muted small">On update, fields you leave out keep their value and null clears one. Send <code>version</code> to get a 409 instead of overwriting someone else&apos;s change. Each key may make {Number(process.env.MUNKIVAULT_API_RATE_LIMIT) || 300} requests a minute. Errors look like <code>{`{"error":{"code":"invalid","message":"..."}}`}</code>.</p>
      </section>
    </div>
  );
}
