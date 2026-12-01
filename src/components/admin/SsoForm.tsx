"use client";

import { startTransition, useActionState } from "react";
import { saveSsoAction, testSsoAction } from "@/app/settings-actions";
import { Message } from "../ui";

type Props = { config: { enabled: boolean; issuer: string; clientId: string; hasSecret: boolean; name: string; allowedDomains: string[]; autoProvision: boolean } };

export function SsoForm({ config }: Props) {
  const [saved, save, saving] = useActionState(saveSsoAction, null);
  const [tested, test, testing] = useActionState(testSsoAction, null);
  return (
    // Submitting by hand stops React from clearing the form after an action, so testing and then saving keeps what was typed.
    // The action attribute stays for submissions made before the page has hydrated.
    <form action={save} className="card card-body" onSubmit={(e) => {
      e.preventDefault();
      const submitter = (e.nativeEvent as SubmitEvent).submitter;
      const data = new FormData(e.currentTarget);
      startTransition(() => (submitter?.dataset.test ? test : save)(data));
    }}>
      <label className="switch-row" style={{ marginBottom: 16 }}>
        <input type="checkbox" role="switch" name="enabled" defaultChecked={config.enabled} />
        <span className="switch" aria-hidden />
        <span><strong>Single sign-on</strong><span className="muted small">Show a "Continue with ..." button on the sign-in page</span></span>
      </label>
      <div className="form-grid">
        <div className="wide">
          <label htmlFor="issuer">Issuer URL</label>
          <input id="issuer" name="issuer" type="url" className="mono" defaultValue={config.issuer} placeholder="https://login.microsoftonline.com/<tenant-id>/v2.0" />
          <div className="help">Microsoft Entra ID: https://login.microsoftonline.com/TENANT_ID/v2.0. Google: https://accounts.google.com. Okta, Keycloak and Authentik show it in their app settings.</div>
        </div>
        <div><label htmlFor="clientId">Client (application) ID</label><input id="clientId" name="clientId" type="text" className="mono" defaultValue={config.clientId} autoComplete="off" /></div>
        <div>
          <label htmlFor="clientSecret">Client secret</label>
          <input id="clientSecret" name="clientSecret" type="password" autoComplete="new-password" placeholder={config.hasSecret ? "Stored. Leave empty to keep it." : "Optional for public clients"} />
          {config.hasSecret ? <label className="check small" style={{ marginTop: 6 }}><input type="checkbox" name="clearSecret" />Remove the stored secret</label> : null}
          <div className="help">Stored encrypted with the master key.</div>
        </div>
        <div><label htmlFor="name">Button label</label><input id="name" name="name" type="text" maxLength={60} defaultValue={config.name} placeholder="Microsoft 365" /></div>
        <div>
          <label htmlFor="allowedDomains">Allowed email domains</label>
          <input id="allowedDomains" name="allowedDomains" type="text" defaultValue={config.allowedDomains.join(", ")} placeholder="contoso.com, contoso.com.au" />
          <div className="help">Leave empty to allow anyone your identity provider signs in.</div>
        </div>
        <div className="wide">
          <label className="switch-row">
            <input type="checkbox" role="switch" name="autoProvision" defaultChecked={config.autoProvision} />
            <span className="switch" aria-hidden />
            <span><strong>Create accounts on first sign-in</strong><span className="muted small">New people start with no organization access until someone grants it. Off: an administrator must add them under Users first.</span></span>
          </label>
        </div>
      </div>
      <div className="form-foot">
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "Saving..." : "Save"}</button>
        <button type="submit" formAction={test} data-test="1" className="btn" disabled={testing}>{testing ? "Testing..." : "Test connection"}</button>
      </div>
      {tested ? <div style={{ marginTop: 12 }}><Message state={tested} /></div> : null}
      {saved ? <div style={{ marginTop: 12 }}><Message state={saved} /></div> : null}
    </form>
  );
}
