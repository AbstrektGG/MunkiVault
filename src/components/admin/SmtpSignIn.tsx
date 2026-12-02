"use client";

import { useState } from "react";
import { SMTP_AUTH_METHODS, type SmtpAuthMethod } from "@/lib/smtp-auth";

type Stored = { password: boolean; clientSecret: boolean; serviceAccount: boolean; refreshToken: boolean };

// How MunkiVault signs in to the mail server: a password, or OAuth 2.0 for Microsoft 365, Google Workspace
// or another provider (lib/smtp-auth.ts). Secrets are never sent back to the page: a stored one shows as
// "Saved", and an empty box keeps it.
export function SmtpSignIn({ method: initial, user, tenantId, clientId, tokenUrl, stored }: {
  method: SmtpAuthMethod; user: string; tenantId: string; clientId: string; tokenUrl: string; stored: Stored;
}) {
  const [method, setMethod] = useState<SmtpAuthMethod>(initial);
  const keep = (has: boolean) => (has ? "Saved. Leave empty to keep it." : "");
  const suggest = (m: SmtpAuthMethod) => {
    // Fill in the provider's server when the box is still empty.
    const host = document.getElementById("smtpHost") as HTMLInputElement | null;
    if (host && !host.value) host.value = m === "microsoft" ? "smtp.office365.com" : m === "google" ? "smtp.gmail.com" : "";
  };
  return (
    <>
      <div className="wide">
        <label htmlFor="smtpAuth">Sign in with</label>
        <select id="smtpAuth" name="smtpAuth" value={method} onChange={(e) => { const m = e.target.value as SmtpAuthMethod; setMethod(m); suggest(m); }} style={{ maxWidth: 360 }}>
          {SMTP_AUTH_METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="smtpUser">{method === "password" ? "Username" : "Send as (mailbox)"}</label>
        <input id="smtpUser" name="smtpUser" type="text" autoComplete="off" defaultValue={user} placeholder={method === "password" ? "" : "alerts@contoso.com"} />
        <div className="help">{method === "password" ? "Leave empty for a relay that does not need sign-in." : "The mailbox MunkiVault signs in as and sends from."}</div>
      </div>
      {method === "password" ? (
        <div>
          <label htmlFor="smtpPassword">Password</label>
          <input id="smtpPassword" name="smtpPassword" type="password" autoComplete="new-password" placeholder={keep(stored.password)} />
          {stored.password ? <label className="check small" style={{ marginTop: 6 }}><input type="checkbox" name="clear_smtpPassword" />Remove</label> : null}
        </div>
      ) : <div />}
      {method === "microsoft" ? (
        <>
          <div><label htmlFor="smtpTenantId">Directory (tenant) ID</label><input id="smtpTenantId" name="smtpTenantId" type="text" className="mono" defaultValue={tenantId} placeholder="00000000-0000-0000-0000-000000000000" /></div>
          <div><label htmlFor="smtpClientId">Application (client) ID</label><input id="smtpClientId" name="smtpClientId" type="text" className="mono" defaultValue={clientId} /></div>
          <div><label htmlFor="smtpClientSecret">Client secret</label><input id="smtpClientSecret" name="smtpClientSecret" type="password" autoComplete="new-password" placeholder={keep(stored.clientSecret)} /></div>
          <div className="wide help">
            In Entra ID: register an app, add a client secret, and grant it the Office 365 Exchange Online application permission <span className="mono">SMTP.SendAsApp</span> with admin consent.
            Then in Exchange Online PowerShell, register its service principal and give it the mailbox:
            <span className="mono"> New-ServicePrincipal</span> and <span className="mono">Add-MailboxPermission -AccessRights FullAccess</span>.
            SMTP AUTH must be turned on for that mailbox. Use smtp.office365.com, port 587, STARTTLS.
          </div>
        </>
      ) : null}
      {method === "google" ? (
        <>
          <div className="wide">
            <label htmlFor="smtpServiceAccount">Service account key (JSON)</label>
            <textarea id="smtpServiceAccount" name="smtpServiceAccount" rows={4} className="mono" spellCheck={false} placeholder={stored.serviceAccount ? "Saved. Leave empty to keep it." : '{ "type": "service_account", ... }'} />
          </div>
          <div className="wide help">
            In Google Cloud: create a service account and a JSON key. In the Google Admin console: Security, API controls, Domain-wide delegation,
            add the service account&apos;s client ID with the scope <span className="mono">https://mail.google.com/</span>. Use smtp.gmail.com, port 465 TLS or 587 STARTTLS.
          </div>
        </>
      ) : null}
      {method === "oauth" ? (
        <>
          <div><label htmlFor="smtpClientId">Client ID</label><input id="smtpClientId" name="smtpClientId" type="text" className="mono" defaultValue={clientId} /></div>
          <div><label htmlFor="smtpClientSecret">Client secret</label><input id="smtpClientSecret" name="smtpClientSecret" type="password" autoComplete="new-password" placeholder={keep(stored.clientSecret)} /></div>
          <div><label htmlFor="smtpRefreshToken">Refresh token</label><input id="smtpRefreshToken" name="smtpRefreshToken" type="password" autoComplete="new-password" placeholder={keep(stored.refreshToken)} /></div>
          <div><label htmlFor="smtpTokenUrl">Token URL</label><input id="smtpTokenUrl" name="smtpTokenUrl" type="text" className="mono" defaultValue={tokenUrl} placeholder="https://provider.example/oauth2/token" /></div>
          <div className="wide help">MunkiVault exchanges the refresh token for an access token at the token URL whenever it sends, and signs in with XOAUTH2.</div>
        </>
      ) : null}
    </>
  );
}
