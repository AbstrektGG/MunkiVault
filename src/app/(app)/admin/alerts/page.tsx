import { requireAdmin } from "@/lib/auth";
import { notifySettings, readSetting } from "@/lib/settings";
import { saveAlertsAction, sendDigestNowAction, testAlertAction } from "@/app/integration-actions";
import { ActionForm, Submit } from "@/components/ui";
import { SmtpSignIn } from "@/components/admin/SmtpSignIn";
import { LocalTime } from "@/components/LocalTime";
import { Switch } from "@/components/admin/Switch";

export const metadata = { title: "Alerts" };

const HOURS = Array.from({ length: 24 }, (_, h) => [h, `${String(h).padStart(2, "0")}:00`] as const);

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

export default async function AlertsPage() {
  await requireAdmin();
  const [n, state] = await Promise.all([
    notifySettings(), readSetting<{ lastSentAt?: string; lastError?: string; lastErrorAt?: string; lastDigest?: string }>("notifications_state"),
  ]);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return (
    <div className="stack" style={{ maxWidth: 980 }}>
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
            <SmtpSignIn method={n.smtp?.auth ?? "password"} user={n.smtp?.user ?? ""} tenantId={n.smtp?.oauth?.tenantId ?? ""} clientId={n.smtp?.oauth?.clientId ?? ""}
              tokenUrl={n.smtp?.oauth?.tokenUrl ?? ""} stored={{ password: Boolean(n.smtp?.password), clientSecret: Boolean(n.smtp?.oauth?.clientSecret),
                serviceAccount: Boolean(n.smtp?.oauth?.serviceAccount), refreshToken: Boolean(n.smtp?.oauth?.refreshToken) }} />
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

    </div>
  );
}
