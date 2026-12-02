import Link from "next/link";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { breachCoverage } from "@/lib/breach";
import { breachSettings, healthSettings, HEALTH_DEFAULTS, MIN_LENGTH_RANGE } from "@/lib/settings";
import { saveHealthAction } from "@/app/settings-actions";
import { checkAllBreachesAction, saveBreachAction } from "@/app/integration-actions";
import { ActionForm, Submit } from "@/components/ui";
import { RetentionField } from "@/components/RetentionField";
import { LocalTime } from "@/components/LocalTime";
import { Switch } from "@/components/admin/Switch";

export const metadata = { title: "Password health settings" };

export default async function PasswordHealthSettingsPage() {
  await requireAdmin();
  const [rules, breach, orgIds] = await Promise.all([
    healthSettings(), breachSettings(), db.select({ id: organizations.id }).from(organizations),
  ]);
  const coverage = await breachCoverage(orgIds.map((o) => o.id));
  return (
    <div className="stack" style={{ maxWidth: 820 }}>
      <section className="card">
        <div className="card-head"><h2>Rules</h2><Link href="/health" className="btn btn-sm">Open the report</Link></div>
        <div className="card-body stack" style={{ gap: 16 }}>
          <p className="muted">
            What the Password health report flags, for everyone. Common passwords, keyboard runs and season-and-year passwords are always flagged as weak,
            and reused, expired and breached passwords always show.
          </p>
          <ActionForm action={saveHealthAction} className="stack">
            <div className="form-grid">
              <RetentionField name="oldAfterDays" label="Flag a password as old after" unit="days" value={rules.oldAfterDays} fallback={HEALTH_DEFAULTS.oldAfterDays!} max={3650}
                offLabel="Do not flag old passwords" help="Counted from when the password last changed, from version history." />
              <div>
                <label htmlFor="minLength">Minimum length</label>
                <div className="input-row" style={{ alignItems: "center" }}>
                  <input id="minLength" name="minLength" type="number" min={MIN_LENGTH_RANGE[0]} max={MIN_LENGTH_RANGE[1]} defaultValue={rules.minLength} required style={{ maxWidth: 140 }} />
                  <span className="muted">characters</span>
                </div>
                <div className="help">Shorter passwords are flagged as weak. {HEALTH_DEFAULTS.minLength} unless changed.</div>
              </div>
            </div>
            <div><Submit>Save</Submit></div>
          </ActionForm>
        </div>
      </section>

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
    </div>
  );
}
