import { saveSecurityAction } from "@/app/settings-actions";
import { requireAdmin } from "@/lib/auth";
import { securitySettings } from "@/lib/settings";
import { ActionForm, Submit } from "@/components/ui";

export default async function SecuritySettingsPage() {
  const admin = await requireAdmin();
  const s = await securitySettings();
  return (
    <div className="stack" style={{ maxWidth: 820 }}>
      <ActionForm action={saveSecurityAction} className="card card-body">
        <div className="stack" style={{ gap: 18 }}>
          <label className="switch-row">
            <input type="checkbox" role="switch" name="require2fa" defaultChecked={s.require2fa} />
            <span className="switch" aria-hidden />
            <span><strong>Require two-factor sign-in</strong><span className="muted small">Everyone with a local password must set up an authenticator app before they can continue. Single sign-on accounts are not affected; enforce MFA at your identity provider.{admin.passwordHash && !admin.totpEnabled ? " Turn it on for your own account first." : ""}</span></span>
          </label>
          <div style={{ maxWidth: 260 }}>
            <label htmlFor="sessionHours">Sign-in lasts (hours)</label>
            <input id="sessionHours" name="sessionHours" type="number" min={1} max={720} defaultValue={s.sessionHours} />
            <div className="help">After this, people sign in again. Applies to new sign-ins.</div>
          </div>
        </div>
        <div className="form-foot"><Submit>Save</Submit></div>
      </ActionForm>
      <p className="muted small">{s.source === "settings" ? "Saved here." : "Currently taken from MUNKIVAULT_REQUIRE_2FA and SESSION_HOURS. Saving here takes over from them."}</p>
      <section className="card card-body">
        <h2 style={{ marginBottom: 6 }}>Also protecting your data</h2>
        <ul className="plain-list">
          <li>Sign-in attempts are throttled per email and address.</li>
          <li>Passwords, keys, one-time code secrets and attachments are encrypted with the master key.</li>
          <li>Every reveal, copy, download and settings change is in the audit log.</li>
        </ul>
      </section>
    </div>
  );
}
