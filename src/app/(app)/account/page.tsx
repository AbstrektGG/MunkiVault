import { changePasswordAction } from "@/app/actions";
import { requireUser } from "@/lib/auth";
import { ActionForm, Submit } from "@/components/ui";
import { ThemeSwitch } from "@/components/ThemeSwitch";
import Link from "next/link";
import { RegenerateRecovery } from "@/components/TwoFactorSetup";
import { disableTotpAction } from "@/app/twofactor-actions";
import { PageHead } from "@/components/server";

export const metadata = { title: "Account" };

export default async function AccountPage() {
  const user = await requireUser();
  return (
    <div className="stack" style={{ maxWidth: 520 }}>
      <PageHead eyebrow="Your account" title="Account" />
      <section className="card card-body">
        <dl className="fields">
          <div><dt>Name</dt><dd>{user.name}</dd></div>
          <div><dt>Email</dt><dd>{user.email}</dd></div>
          <div><dt>Role</dt><dd>{user.role === "admin" ? "Administrator" : "Member"}</dd></div>
          <div><dt>Sign-in</dt><dd>{[user.passwordHash ? "Local password" : null, user.ssoSubject ? "Single sign-on" : null].filter(Boolean).join(", ") || "Single sign-on (not yet linked)"}</dd></div>
        </dl>
      </section>
      <section className="card card-body">
        <h2 style={{ marginBottom: 6 }}>Two-factor sign-in</h2>
        {!user.passwordHash ? <p className="muted">You sign in with single sign-on, so your identity provider handles multi-factor authentication.</p>
          : user.totpEnabled ? (
            <div className="stack" style={{ gap: 14 }}>
              <p><span className="badge badge-ok">On</span> You enter a code from your authenticator app after your password. {user.recoveryCodes.length} recovery code{user.recoveryCodes.length === 1 ? "" : "s"} left.</p>
              <RegenerateRecovery />
              <details>
                <summary className="link-btn">Turn off two-factor sign-in</summary>
                <ActionForm action={disableTotpAction} className="row">
                  <div><label htmlFor="off-password">Password</label><input id="off-password" name="password" type="password" autoComplete="current-password" required /></div>
                  <div><label htmlFor="off-code">Current code</label><input id="off-code" name="code" type="text" inputMode="numeric" required maxLength={7} className="mono" style={{ width: 140 }} /></div>
                  <Submit className="btn btn-danger">Turn off</Submit>
                </ActionForm>
              </details>
            </div>
          ) : (
            <div className="stack" style={{ gap: 10 }}>
              <p className="muted">Add a code from your phone to every sign-in, so a stolen password is not enough.</p>
              <div><Link href="/setup-2fa" className="btn btn-primary">Set up two-factor sign-in</Link></div>
            </div>
          )}
      </section>
      <section className="card card-body">
        <h2 style={{ marginBottom: 6 }}>Appearance</h2>
        <p className="muted small" style={{ marginBottom: 12 }}>Choose a theme for this browser. System follows your computer&apos;s light or dark setting.</p>
        <ThemeSwitch />
      </section>
      {user.passwordHash ? (
        <section className="card card-body">
          <h2 style={{ marginBottom: 12 }}>Change password</h2>
          <ActionForm action={changePasswordAction} className="stack">
            <div><label htmlFor="current">Current password</label><input id="current" name="current" type="password" autoComplete="current-password" required /></div>
            <div><label htmlFor="next">New password</label><input id="next" name="next" type="password" autoComplete="new-password" minLength={12} required /></div>
            <div><label htmlFor="confirm">Confirm new password</label><input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={12} required /></div>
            <div><Submit>Update password</Submit></div>
          </ActionForm>
        </section>
      ) : null}
    </div>
  );
}
