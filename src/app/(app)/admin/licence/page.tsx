import { checkLicenceNowAction, checkUpdatesNowAction, saveLicenceKeyAction } from "@/app/settings-actions";
import { requireAdmin } from "@/lib/auth";
import { licenceServerUrl, licenceView } from "@/lib/licence";
import { reasonText, type LicenceState } from "@/lib/licence-rules";
import { updateStatus } from "@/lib/updates";
import { isDemo } from "@/lib/demo";
import { fmtDateTime } from "@/lib/format";
import { ActionForm, Submit } from "@/components/ui";

export const metadata = { title: "Licence and updates" };

const STATE: Record<LicenceState, [string, string]> = {
  active: ["Licensed", "badge-ok"],
  activating: ["Activating", "badge-warning"],
  grace: ["Licensed, server unreachable", "badge-warning"],
  unlicensed: ["Not licensed: read-only", "badge-expired"],
};

const when = (iso: string | null) => (iso ? fmtDateTime(new Date(iso)) : "Never");

export default async function LicencePage() {
  await requireAdmin();
  if (isDemo()) {
    return (
      <section className="card card-body" style={{ maxWidth: 900 }}>
        <h2 style={{ marginBottom: 6 }}>Not in the demo</h2>
        <p className="muted">
          A real install checks in with the MunkiWho licence it comes with, and tells administrators here when a new
          version is out. The demo has no licence and never checks in.
        </p>
      </section>
    );
  }
  const [l, u] = await Promise.all([licenceView(), updateStatus()]);
  const [label, tone] = STATE[l.state];
  return (
    <div className="stack" style={{ maxWidth: 900 }}>
      <section className="card">
        <div className="card-head"><h2>Licence</h2><span className={`badge ${tone}`}>{label}</span></div>
        <div className="card-body stack" style={{ gap: 16 }}>
          <p className="muted">
            MunkiVault is included with MunkiWho Business and Enterprise. Enter your MunkiWho licence key: the same
            key your MunkiWho server uses, shown in the Munki customer portal under Licences.
          </p>
          {l.state !== "active" ? (
            <div className={`alert ${l.licensed ? "alert-warning" : "alert-error"}`}>
              {l.state === "activating" ? `Waiting for the first check-in. ${l.daysLeft} day${l.daysLeft === 1 ? "" : "s"} left before MunkiVault becomes read-only.`
                : l.state === "grace" ? `The licence server has not been reachable. MunkiVault keeps working for ${l.daysLeft} more day${l.daysLeft === 1 ? "" : "s"}.`
                : `${reasonText(l.reason)} Until this is fixed, nobody can create, edit or delete. Everyone can still sign in, view, reveal, copy and export.`}
              {l.error ? <div className="small" style={{ marginTop: 4 }}>Last problem: {l.error}</div> : null}
            </div>
          ) : null}
          <dl className="fields">
            <div><dt>Key</dt><dd className="mono">{l.keyHint ?? "None"}{l.keySource === "environment" ? <span className="muted small"> (from MUNKIVAULT_LICENSE_KEY)</span> : null}</dd></div>
            <div><dt>MunkiWho plan</dt><dd>{l.verdict?.plan ?? "Unknown"}</dd></div>
            <div><dt>Last check-in</dt><dd>{when(l.lastCheckAt)}</dd></div>
            <div><dt>Last successful check-in</dt><dd>{when(l.lastOkAt)}</dd></div>
            {l.verdict?.trialEndsAt ? <div><dt>Trial ends</dt><dd>{when(l.verdict.trialEndsAt)}</dd></div> : null}
            {l.verdict?.expiresAt ? <div><dt>Licence expires</dt><dd>{when(l.verdict.expiresAt)}</dd></div> : null}
          </dl>
          <ActionForm action={saveLicenceKeyAction} resetOnOk>
            <label htmlFor="licenceKey">{l.keyHint ? "Replace the key" : "Licence key"}</label>
            <div className="input-row">
              <input id="licenceKey" name="licenceKey" type="text" autoComplete="off" spellCheck={false} placeholder="MSEE-XXXX-XXXX-XXXX-XXXX" className="mono" />
              <Submit>Save and check</Submit>
            </div>
            <div className="help">Stored encrypted with the master key. Save an empty box to remove it. MunkiVault sends the key and its version number to {licenceServerUrl()} every 12 hours, and nothing else.</div>
          </ActionForm>
          {l.keyHint ? <ActionForm action={checkLicenceNowAction}><Submit className="btn">Check now</Submit></ActionForm> : null}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Updates</h2>
          {u.available ? <span className="badge badge-accent">Update available</span> : u.latest ? <span className="badge badge-ok">Up to date</span> : null}
        </div>
        <div className="card-body stack" style={{ gap: 16 }}>
          {!u.enabled ? <p className="muted">Update checking is off (MUNKIVAULT_UPDATE_CHECK=off).</p> : null}
          <dl className="fields">
            <div><dt>This version</dt><dd className="mono">{u.current}</dd></div>
            <div><dt>Latest release</dt><dd className="mono">{u.latest?.version ?? "None published yet"}</dd></div>
            <div><dt>Last checked</dt><dd>{when(u.checkedAt)}</dd></div>
            {u.latest?.publishedAt ? <div><dt>Released</dt><dd>{when(u.latest.publishedAt)}</dd></div> : null}
          </dl>
          {u.error ? <div className="alert alert-error">Last check failed: {u.error}</div> : null}
          {u.available && u.latest ? (
            <div className="stack" style={{ gap: 8 }}>
              <p>Version <strong>{u.latest.version}</strong> is available. To install it, on the server that runs MunkiVault:</p>
              <div className="code-block"><pre>./scripts/update.sh</pre></div>
              <p className="muted small">
                That is for Docker installs. For an npm install, run <code>./scripts/update-local.sh</code>. Your data and settings are kept,
                and database changes apply when it starts. The release is also available to download from{" "}
                <a href={u.latest.url} rel="noreferrer">{new URL(u.latest.url).host}</a> (SHA-256 <span className="mono">{u.latest.sha256.slice(0, 12)}</span>).
              </p>
            </div>
          ) : null}
          {u.enabled ? <ActionForm action={checkUpdatesNowAction}><Submit className="btn">Check for updates</Submit></ActionForm> : null}
        </div>
      </section>
    </div>
  );
}
