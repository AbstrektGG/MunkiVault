import Link from "next/link";
import { asc, isNull } from "drizzle-orm";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { breachCoverage } from "@/lib/breach";
import { breachSettings, entraConnections, notifySettings, readSetting } from "@/lib/settings";
import {
  checkAllBreachesAction, deleteEntraAction, saveAlertsAction, saveBreachAction, sendDigestNowAction, syncEntraAction, testAlertAction,
} from "@/app/integration-actions";
import { ActionForm, ConfirmButton, Submit } from "@/components/ui";
import { EntraForm } from "@/components/admin/EntraForm";
import { LocalTime } from "@/components/LocalTime";
import { Fold } from "@/components/Fold";

export const metadata = { title: "Integrations" };

const HOURS = Array.from({ length: 24 }, (_, h) => [h, `${String(h).padStart(2, "0")}:00`] as const);

function Switch({ name, checked, title, help }: { name: string; checked: boolean; title: string; help: string }) {
  return (
    <label className="switch-row">
      <input type="checkbox" role="switch" name={name} defaultChecked={checked} />
      <span className="switch" aria-hidden />
      <span><strong>{title}</strong><span className="muted small">{help}</span></span>
    </label>
  );
}

function Stored({ id, label, stored, placeholder, help }: { id: string; label: string; stored: boolean; placeholder: string; help?: string }) {
  return (
    <div className="wide">
      <label htmlFor={id}>{label}</label>
      <input id={id} name={id} type="password" className="mono" autoComplete="off" placeholder={stored ? "Saved. Leave empty to keep it." : placeholder} />
      {help ? <div className="help">{help}</div> : null}
      {stored ? <label className="check small" style={{ marginTop: 6 }}><input type="checkbox" name={`clear_${id}`} />Remove</label> : null}
    </div>
  );
}

export default async function IntegrationsPage() {
  await requireAdmin();
  const [n, state, breach, conns, orgs] = await Promise.all([
    notifySettings(), readSetting<{ lastSentAt?: string; lastError?: string; lastErrorAt?: string; lastDigest?: string }>("notifications_state"),
    breachSettings(), entraConnections(),
    db.select({ id: organizations.id, name: organizations.name }).from(organizations).where(isNull(organizations.ownerId)).orderBy(asc(organizations.name)),
  ]);
  const coverage = await breachCoverage((await db.select({ id: organizations.id }).from(organizations)).map((o) => o.id));
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return (
    <div className="stack" style={{ maxWidth: 980 }}>
      {/* ---------- Alerts ---------- */}
      <section className="card card-body" id="alerts">
        <h2>Alerts</h2>
        <p className="muted" style={{ margin: "4px 0 14px" }}>Send a daily summary of what is expired or due, changes waiting for approval, and checklist assignments to Microsoft Teams, Slack or email. Personal vaults are never included.</p>
        <ActionForm action={saveAlertsAction}>
          <div className="form-grid">
            <Stored id="teamsUrl" label="Microsoft Teams webhook" stored={Boolean(n.teamsUrl)} placeholder="https://...webhook.office.com/... or a Workflows webhook URL"
              help={'In Teams: the channel\'s ... menu, Workflows, "Post to a channel when a webhook request is received". Copy the URL it gives you.'} />
            <Stored id="slackUrl" label="Slack webhook" stored={Boolean(n.slackUrl)} placeholder="https://hooks.slack.com/services/..." help="A Slack app with Incoming Webhooks turned on, added to the channel." />
          </div>
          <h3 className="sub-head">Email (SMTP)</h3>
          <div className="form-grid">
            <div><label htmlFor="smtpHost">Server</label><input id="smtpHost" name="smtpHost" type="text" className="mono" defaultValue={n.smtp?.host} placeholder="smtp.office365.com" /><div className="help">Leave empty to turn email off.</div></div>
            <div className="row" style={{ alignItems: "flex-start" }}>
              <div style={{ width: 110 }}><label htmlFor="smtpPort">Port</label><input id="smtpPort" name="smtpPort" type="number" min={1} max={65535} defaultValue={n.smtp?.port ?? 587} /></div>
              <div style={{ flex: 1 }}><label htmlFor="smtpSecurity">Security</label>
                <select id="smtpSecurity" name="smtpSecurity" defaultValue={n.smtp?.security ?? "starttls"}>
                  <option value="starttls">STARTTLS (usually port 587)</option><option value="tls">TLS (usually port 465)</option><option value="none">None (internal relay only)</option>
                </select></div>
            </div>
            <div><label htmlFor="smtpUser">Username</label><input id="smtpUser" name="smtpUser" type="text" autoComplete="off" defaultValue={n.smtp?.user} /><div className="help">Leave empty for a relay that does not need sign-in.</div></div>
            <div><label htmlFor="smtpPassword">Password</label><input id="smtpPassword" name="smtpPassword" type="password" autoComplete="new-password" placeholder={n.smtp?.password ? "Saved. Leave empty to keep it." : ""} />
              {n.smtp?.password ? <label className="check small" style={{ marginTop: 6 }}><input type="checkbox" name="clear_smtpPassword" />Remove</label> : null}</div>
            <div><label htmlFor="smtpFrom">From</label><input id="smtpFrom" name="smtpFrom" type="text" defaultValue={n.smtp?.from} placeholder="MunkiVault <munkivault@contoso.com>" /></div>
            <div><label htmlFor="recipients">Send summaries and approvals to</label><input id="recipients" name="recipients" type="text" defaultValue={n.recipients.join(", ")} placeholder="itteam@contoso.com" /><div className="help">Checklist assignments go to the person assigned.</div></div>
          </div>
          <h3 className="sub-head">What to send</h3>
          <div className="stack" style={{ gap: 12 }}>
            <Switch name="digest" checked={n.digest} title="Daily summary of expiries" help="Only sent when something is expired (in the last 30 days) or due." />
            <div className="row" style={{ paddingLeft: 52 }}>
              <label htmlFor="digestHour" className="small">Send at</label>
              <select id="digestHour" name="digestHour" defaultValue={n.digestHour} style={{ width: 100 }}>{HOURS.map(([h, l]) => <option key={h} value={h}>{l}</option>)}</select>
              <span className="muted small">({tz}) and look ahead</span>
              <input name="digestDays" type="number" min={1} max={365} defaultValue={n.digestDays} style={{ width: 80 }} aria-label="Days to look ahead" />
              <span className="muted small">days</span>
            </div>
            <Switch name="changes" checked={n.changes} title="Changes waiting for approval" help="When a change is submitted, or sent back for approval after its plan changed." />
            <Switch name="checklists" checked={n.checklists} title="Checklist assignments (email)" help="Emails the person a checklist is assigned to." />
          </div>
          <div className="form-foot"><Submit>Save alerts</Submit></div>
        </ActionForm>
        <div className="row" style={{ marginTop: 14, borderTop: "1px solid var(--mv-border)", paddingTop: 14 }}>
          <ActionForm action={testAlertAction.bind(null, "teams")}><Submit className="btn btn-sm">Test Teams</Submit></ActionForm>
          <ActionForm action={testAlertAction.bind(null, "slack")}><Submit className="btn btn-sm">Test Slack</Submit></ActionForm>
          <ActionForm action={testAlertAction.bind(null, "email")}><Submit className="btn btn-sm">Test email</Submit></ActionForm>
          <ActionForm action={sendDigestNowAction}><Submit className="btn btn-sm">Send the summary now</Submit></ActionForm>
        </div>
        <p className="muted small" style={{ marginTop: 10 }}>
          {state?.lastSentAt ? <>Last sent <LocalTime iso={state.lastSentAt} />.</> : "Nothing sent yet."}
          {state?.lastError ? <> <span className="text-danger">Last problem (<LocalTime iso={state.lastErrorAt!} />): {state.lastError}</span></> : null}
        </p>
      </section>

      {/* ---------- Breached passwords ---------- */}
      <section className="card card-body" id="breaches">
        <h2>Breached password check</h2>
        <p className="muted" style={{ margin: "4px 0 14px" }}>
          Checks stored passwords against Have I Been Pwned&apos;s list of over 900 million passwords from data breaches. Only the first 5 characters of each
          password&apos;s SHA-1 hash leave this server, never the password; that prefix matches hundreds of others. Results show on Password health. Runs daily and
          after a password changes. Free, no account needed. The server must be able to reach api.pwnedpasswords.com.
        </p>
        <ActionForm action={saveBreachAction}>
          <Switch name="enabled" checked={breach.enabled} title="Check passwords for breaches" help="Off by default because it contacts an outside service." />
          <div className="form-foot"><Submit>Save</Submit></div>
        </ActionForm>
        {breach.enabled ? (
          <div className="row" style={{ marginTop: 12 }}>
            <ActionForm action={checkAllBreachesAction}><Submit className="btn btn-sm">Check all passwords now</Submit></ActionForm>
            <span className="muted small">{coverage.checked} of {coverage.total} passwords checked{coverage.lastChecked ? <>, last <LocalTime iso={coverage.lastChecked.toISOString()} /></> : null}.</span>
          </div>
        ) : null}
      </section>

      {/* ---------- Entra ID ---------- */}
      <section className="card card-body" id="entra">
        <h2>Microsoft Entra ID app registrations</h2>
        <p className="muted" style={{ margin: "4px 0 10px" }}>
          Keeps an Azure service principal entry for every app registration that has a client secret or certificate, with the next expiry date, so they show on
          Expirations, the dashboard and the daily summary. Add one connection per tenant. Syncs daily. Secret values are never read; any you store yourself are kept.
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
        <p className="muted" style={{ margin: "4px 0 10px" }}>Bring entries in from Keeper (JSON or CSV export), keeping folders. Anyone who can edit a vault can import into it, including their own.</p>
        <Link href="/import" className="btn">Import from Keeper</Link>
      </section>
    </div>
  );
}
