import { resetSsoAction } from "@/app/settings-actions";
import { requireAdmin } from "@/lib/auth";
import { redirectUri } from "@/lib/oidc";
import { settingMeta, ssoConfig } from "@/lib/settings";
import { fmtDateTime } from "@/lib/format";
import { SsoForm } from "@/components/admin/SsoForm";
import { ConfirmButton, CopyButton } from "@/components/ui";

export default async function SsoSettingsPage() {
  await requireAdmin();
  const [config, meta] = await Promise.all([ssoConfig(), settingMeta("sso")]);
  const envSet = Boolean(process.env.OIDC_ISSUER || process.env.OIDC_CLIENT_ID);
  return (
    <div className="stack" style={{ maxWidth: 900 }}>
      <section className="card card-body">
        <h2 style={{ marginBottom: 6 }}>Register MunkiVault with your identity provider</h2>
        <p className="muted" style={{ marginBottom: 10 }}>Create a web application (OpenID Connect) and add this redirect URI. Ask for the openid, email and profile scopes.</p>
        <div className="row"><span className="mono setting-value">{redirectUri()}</span><CopyButton value={redirectUri()} /></div>
      </section>
      <SsoForm config={{ ...config, hasSecret: Boolean(config.clientSecret) }} />
      <p className="muted small">
        {config.source === "settings" ? <>Saved here{meta ? ` on ${fmtDateTime(meta.updatedAt)}` : ""}.{envSet ? " This overrides the OIDC_* environment variables." : ""}</>
          : envSet ? "Currently taken from the OIDC_* environment variables. Saving here takes over from them." : "Not configured."}
      </p>
      {config.source === "settings" && envSet ? (
        <ConfirmButton className="btn btn-sm" action={resetSsoAction} question="Stop using the settings saved here and go back to the OIDC_* environment variables?">Use environment variables instead</ConfirmButton>
      ) : null}
    </div>
  );
}
