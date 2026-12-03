"use client";

import { Fragment, startTransition, useActionState, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowUp, Download, KeyRound, Wand2, X } from "lucide-react";
import { fetchCertAction, saveEntryAction } from "@/app/actions";
import { canLinkCredentials, CREDENTIAL_SOURCES, defFor, type FieldDef, type Kind, lowerLabel } from "@/lib/entities";
import { MarkdownEditor } from "./MarkdownEditor";
import { OtpScan, type ScannedOtp } from "./OtpScan";
import { PasswordGenerator } from "./PasswordGenerator";
import { Message } from "./ui";

type Props = {
  kind: Kind; orgId: string; id: string | null; version: number;
  // Current values. Secrets are never included; `stored` lists the secret fields that have a value.
  values: Record<string, string | number | null>;
  stored: string[];
  assets: { id: string; name: string }[];
  folders: { id: string; label: string }[];
  folderId: string | null;
  cancelHref: string;
  // Systems and Web logins: credentials in this vault that can be linked, and the ones linked now (default first).
  credentialOptions?: { id: string; label: string }[];
  linkedIds?: string[];
  // Credentials only: a system or Web login to link the new credential to once it is created.
  linkTo?: string | null;
  // Item entries only: the entry type (API key, SSH key, contact, ...).
  type?: string;
};

// The credentials linked to a system or a Web login, in order: the first is the default.
function LinkedCredentials({ options, initialLinked, help }: { options: { id: string; label: string }[]; initialLinked: string[]; help: string }) {
  const [linked, setLinked] = useState(initialLinked.filter((id) => options.some((o) => o.id === id)));
  const label = (id: string) => options.find((o) => o.id === id)?.label ?? "Unknown";
  const move = (i: number) => setLinked((l) => { const n = [...l]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; });
  return (
    <div className="stack" style={{ gap: 8, marginTop: 10 }}>
      {linked.length ? (
        <ul className="link-list">
          {linked.map((id, i) => (
            <li key={id}>
              <input type="hidden" name="credentialIds" value={id} />
              <KeyRound size={14} className="ico ico-key" aria-hidden />
              <span className="grow">{label(id)}</span>
              {i === 0 ? <span className="badge badge-accent">Default</span>
                : <button type="button" className="btn btn-ghost btn-sm" onClick={() => move(i)} title="Move up"><ArrowUp size={13} />Make earlier</button>}
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLinked(linked.filter((x) => x !== id))} aria-label={`Unlink ${label(id)}`}><X size={13} />Unlink</button>
            </li>
          ))}
        </ul>
      ) : <p className="help">No credentials linked yet.</p>}
      <select aria-label="Link a credential" value="" onChange={(e) => { if (e.target.value) setLinked([...linked, e.target.value]); }}>
        <option value="">{options.length ? "Link a credential from this vault..." : "This vault has no credentials yet"}</option>
        {options.filter((o) => !linked.includes(o.id)).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
      <p className="help">{help}</p>
    </div>
  );
}

function CredentialSource({ initialSource, vaultKey, options, initialLinked, customFields }: {
  initialSource: string; vaultKey: string; options: { id: string; label: string }[]; initialLinked: string[]; customFields: ReactNode;
}) {
  const [source, setSource] = useState(initialSource || "none");
  return (
    <fieldset className="cred-source" id="credentials">
      <legend>Credentials</legend>
      <div className="radio-row">
        {CREDENTIAL_SOURCES.map(([v, l]) => (
          <label key={v} className="check"><input type="radio" name="credentialSource" value={v} checked={source === v} onChange={() => setSource(v)} />{l}</label>
        ))}
      </div>
      {source === "linked" ? (
        <LinkedCredentials options={options} initialLinked={initialLinked}
          help="The first credential is used for Connect and the copy actions. The same credential can be linked to any number of devices." />
      ) : null}
      {source === "user" ? (
        <div style={{ marginTop: 10 }}>
          <label htmlFor="userVaultKey">Credential name in each user&apos;s personal vault *</label>
          <input id="userVaultKey" name="userVaultKey" type="text" defaultValue={vaultKey} required placeholder="Contoso domain" />
          <p className="help">Each person uses the credential with this exact name from their own vault, so every use is logged under their name.</p>
        </div>
      ) : null}
      {source === "custom" ? (
        <div style={{ marginTop: 10 }}>
          {customFields}
          <p className="help">When you save, you can keep these on this system, or save them as a credential entry of their own and link it here.</p>
        </div>
      ) : null}
    </fieldset>
  );
}

export function EntryForm({ kind, orgId, id, version, values, stored, assets, folders, folderId, cancelHref, credentialOptions = [], linkedIds = [], linkTo, type }: Props) {
  const def = defFor(kind, type);
  const [state, action, pending] = useActionState(saveEntryAction.bind(null, kind, orgId, id), null);
  const formRef = useRef<HTMLFormElement>(null);
  const [generatorFor, setGeneratorFor] = useState<string | null>(null);
  const [fetching, setFetching] = useState<string | null>(null);
  // "Save these credentials as a separate entry?": asked once per save of a system with a new password typed.
  const [ask, setAsk] = useState<null | "question" | "name">(null);
  const [credName, setCredName] = useState("");
  const decided = useRef<null | "keep" | "split">(null);
  const splitAndSave = () => {
    if (!credName.trim()) return;
    decided.current = "split"; setAsk(null); formRef.current?.requestSubmit();
  };

  const input = (name: string) => formRef.current?.elements.namedItem(name) as HTMLInputElement | null;

  // Fills the form from a scanned QR code; only empty text fields are overwritten.
  function applyScan(r: ScannedOtp) {
    const set = (name: string, value: string | undefined, onlyIfEmpty = true) => {
      const el = input(name);
      if (!el || !value || (onlyIfEmpty && el.value)) return;
      if (el instanceof HTMLSelectElement && ![...el.options].some((o) => o.value === value)) el.add(new Option(value, value));
      el.value = value;
    };
    set("totp", r.uri, false);
    set("name", r.issuer && r.account ? `${r.issuer} (${r.account})` : r.issuer ?? r.account);
    set("issuer", r.issuer); set("account", r.account);
    set("algorithm", r.algorithm, false); set("digits", r.digits, false); set("period", r.period, false);
    if (kind === "credentials") set("username", r.account);
  }

  async function fetchCert() {
    const host = input("host")?.value.trim();
    if (!host) { setFetching("Enter a host first."); return; }
    setFetching("Connecting...");
    const result = await fetchCertAction(orgId, host, Number(input("port")?.value) || 443);
    if (!result.cert) { setFetching(result.error ?? "Could not fetch the certificate."); return; }
    for (const [key, value] of Object.entries(result.cert)) {
      const el = input(key);
      if (el) el.value = value;
    }
    const nameEl = input("name");
    if (nameEl && !nameEl.value) nameEl.value = result.cert.subject || host;
    setFetching(`Filled in from ${host}. Review and save.`);
  }

  function control(f: FieldDef) {
    const value = values[f.name] ?? "";
    const common = { id: f.name, name: f.name, required: f.required && f.kind !== "secret", className: f.mono ? "mono" : undefined, placeholder: f.placeholder };
    switch (f.kind) {
      case "markdown":
        return <MarkdownEditor name={f.name} defaultValue={String(value)} rows={kind === "documents" ? 22 : 8} orgId={orgId} />;
      case "textarea":
        return <textarea {...common} rows={4} defaultValue={String(value)} />;
      case "code":
        return <textarea {...common} className="mono" rows={12} spellCheck={false} defaultValue={String(value)} />;
      case "select":
      {
        // Keep a stored value that is not one of the usual choices (for example a 45 second OTP period).
        const current = String(value || f.options?.[0]?.[0]);
        const opts = f.options?.some(([v]) => v === current) ? f.options : [...(f.options ?? []), [current, current] as const];
        return <select {...common} defaultValue={current}>{opts?.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
      }
      case "asset":
        return (
          <select {...common} defaultValue={String(value)}>
            <option value="">None</option>
            {assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        );
      case "date":
        return <input {...common} type="date" defaultValue={String(value)} />;
      case "number":
        return <input {...common} type="number" min={0} max={65535} defaultValue={String(value)} />;
      case "secret": {
        const has = stored.includes(f.name);
        return (
          <>
            <div className="input-row">
              {f.multiline ? (
                <textarea {...common} className="mono" rows={6} autoComplete="off" spellCheck={false} data-1p-ignore
                  placeholder={has ? "Stored. Leave empty to keep the current value." : ""} />
              ) : (
                <input {...common} type="text" className="mono" autoComplete="off" spellCheck={false} data-1p-ignore
                  placeholder={has ? "Stored. Leave empty to keep the current value." : ""} />
              )}
              {f.name === "password" || f.name === "wifiPassword" ? (
                <button type="button" className="btn" onClick={() => setGeneratorFor(generatorFor === f.name ? null : f.name)}>
                  <Wand2 size={14} />Generate
                </button>
              ) : null}
            </div>
            {has ? <label className="check" style={{ marginTop: 6 }}><input type="checkbox" name={`clear_${f.name}`} />Remove the stored value</label> : null}
            {generatorFor === f.name ? (
              <div className="popover">
                <PasswordGenerator onUse={(pw) => { const el = input(f.name); if (el) el.value = pw; setGeneratorFor(null); }} />
              </div>
            ) : null}
          </>
        );
      }
      default:
        return f.name === "host" && kind === "certificates" ? (
          <div className="input-row">
            <input {...common} type="text" defaultValue={String(value)} />
            <button type="button" className="btn" onClick={fetchCert}><Download size={14} />Fetch certificate</button>
          </div>
        ) : <input {...common} type="text" defaultValue={String(value)} autoComplete="off" />;
    }
  }

  return (
    // Submitted by hand so that React does not reset the fields when the server reports an error;
    // `action` covers a submit before JavaScript has loaded (it must never fall back to a GET).
    <form ref={formRef} className="card card-body" action={action} onSubmit={(e) => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      const typedSecret = String(data.get("password") ?? "") !== "";
      if (kind === "assets" && data.get("credentialSource") === "custom" && typedSecret && decided.current === null) {
        const system = String(data.get("name") ?? "").trim();
        const user = String(data.get("username") ?? "").trim();
        setCredName(system && user ? `${system} (${user})` : system || user);
        setAsk("question");
        return;
      }
      if (decided.current === "split") { data.set("saveAsCredential", "1"); data.set("credentialName", credName.trim()); }
      decided.current = null;
      startTransition(() => action(data));
    }}>
      <input type="hidden" name="version" value={version} />
      {type ? <input type="hidden" name="type" value={type} /> : null}
      {linkTo ? <input type="hidden" name="linkTo" value={linkTo} /> : null}
      <div className="form-grid">
        {def.fields.map((f, i) => f.name === "userVaultKey" || (kind === "assets" && (f.name === "username" || f.name === "password"))
          || (kind === "otp" && ["algorithm", "digits", "period"].includes(f.name)) ? null
          : kind === "otp" && f.name === "totp" ? (
          <fieldset key={f.name} className="cred-source wide">
            <legend>Authenticator setup</legend>
            <p className="help" style={{ marginTop: 0 }}>When a service shows a QR code to set up an authenticator app, scan it here.</p>
            <OtpScan onScan={applyScan} formRef={formRef} />
            <div className="manual-entry">
              <div className="label">Can&apos;t scan the QR code? Enter the details manually</div>
              <p className="help" style={{ marginTop: 0 }}>Look for &quot;Can&apos;t scan?&quot;, &quot;Enter a setup key&quot; or &quot;Manual entry&quot; on the service&apos;s setup page; it shows the key and, if they differ from the usual, the settings below.</p>
              <div className="form-grid">
                <div className="wide">
                  <label htmlFor="totp">Setup key{id ? "" : " *"}</label>
                  {control(f)}
                  <div className="help">{f.help}</div>
                </div>
                {(["algorithm", "digits", "period"] as const).map((n) => {
                  const fd = def.fields.find((x) => x.name === n)!;
                  return <div key={n}><label htmlFor={n}>{fd.label}</label>{control(fd)}</div>;
                })}
              </div>
              <p className="help">Most services use SHA-1, 6 digits and a new code every 30 seconds. Only change these if the service says so.</p>
            </div>
          </fieldset>
        ) : f.name === "credentialSource" ? (
          <div key={f.name} className="wide">
            <CredentialSource initialSource={String(values.credentialSource ?? "none")} vaultKey={String(values.userVaultKey ?? "")}
              options={credentialOptions} initialLinked={linkedIds}
              customFields={
                <div className="form-grid">
                  {(["username", "password"] as const).map((n) => {
                    const fd = def.fields.find((x) => x.name === n)!;
                    return <div key={n}><label htmlFor={n}>{fd.label}</label>{control(fd)}</div>;
                  })}
                </div>
              } />
          </div>
        ) : (
          <Fragment key={f.name}>
            <div className={f.wide || f.multiline ? "wide" : undefined}>
              <label htmlFor={f.name}>{f.label}{f.required ? " *" : ""}</label>
              {control(f)}
              {f.name === "host" && fetching ? <div className="help" role="status">{fetching}</div> : f.help ? <div className="help">{f.help}</div> : null}
              {f.name === "totp" && kind === "credentials" ? <OtpScan onScan={applyScan} formRef={formRef} /> : null}
            </div>
            {i === 0 ? (
              <div>
                <label htmlFor="folderId">Folder</label>
                <select id="folderId" name="folderId" defaultValue={folderId ?? ""}>
                  <option value="">Top level of the organization</option>
                  {folders.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                </select>
              </div>
            ) : null}
          </Fragment>
        ))}
        {kind === "items" && canLinkCredentials(kind, type) ? (
          <fieldset className="cred-source wide" id="credentials">
            <legend>Linked credentials</legend>
            <p className="help" style={{ marginTop: 0 }}>
              Link credential entries that sign in here, instead of or as well as the username and password above. Linked credentials stay one entry, wherever they are used.
            </p>
            <LinkedCredentials options={credentialOptions} initialLinked={linkedIds}
              help="The first is the default. The same credential can be linked to any number of systems and Web logins." />
          </fieldset>
        ) : null}
      </div>
      {state ? <div style={{ marginTop: 16 }}><Message state={state} /></div> : null}
      <div className="form-foot">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Saving..." : id ? "Save changes" : `Create ${lowerLabel(def.singular)}`}
        </button>
        <Link href={cancelHref} className="btn btn-ghost">Cancel</Link>
      </div>
      {ask ? (
        <div className="modal-backdrop" role="presentation">
          <div className="modal open" role="dialog" aria-modal="true" aria-labelledby="split-title">
            <div className="modal-body">
              {ask === "question" ? (
                <>
                  <h2 id="split-title" style={{ marginBottom: 8 }}>Save these credentials as a separate entry?</h2>
                  <p className="muted" style={{ marginBottom: 16 }}>
                    A separate credential appears under Credentials, can be linked to other systems too, and has its own history.
                    Otherwise the username and password are kept on this system only.
                  </p>
                  <div className="row" style={{ justifyContent: "flex-end" }}>
                    <button type="button" className="btn" onClick={() => { decided.current = "keep"; setAsk(null); formRef.current?.requestSubmit(); }}>
                      No, keep them on this system
                    </button>
                    <button type="button" className="btn btn-primary" autoFocus onClick={() => setAsk("name")}>Yes, save as a credential</button>
                  </div>
                </>
              ) : (
                // Not a <form>: this sits inside the entry form, and forms cannot nest.
                <div>
                  <h2 id="split-title" style={{ marginBottom: 8 }}>Name the credential</h2>
                  <label htmlFor="credentialNameInput">Credential name *</label>
                  <input id="credentialNameInput" type="text" value={credName} onChange={(e) => setCredName(e.target.value)} maxLength={200} autoFocus
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); splitAndSave(); } }} />
                  <p className="help">It is saved in the same folder as this system, and linked to it.</p>
                  <div className="row" style={{ justifyContent: "flex-end", marginTop: 16 }}>
                    <button type="button" className="btn btn-ghost" onClick={() => setAsk("question")}>Back</button>
                    <button type="button" className="btn btn-primary" disabled={!credName.trim()} onClick={splitAndSave}>Save credential and system</button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </form>
  );
}
