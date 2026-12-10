"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { KeyRound } from "lucide-react";
import { createApiKeyAction } from "@/app/api-key-actions";
import { CopyButton } from "../ui";

type Scope = { key: string; label: string; help: string };

// Create an API key. The key is shown once, right here, and never again.
export function ApiKeyForm({ scopes, orgs, base }: { scopes: readonly Scope[]; orgs: { id: string; name: string }[]; base: string }) {
  const [state, action, pending] = useActionState(createApiKeyAction, null);
  const [mode, setMode] = useState<"all" | "some">("all");
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.token) { form.current?.reset(); setMode("all"); } }, [state]);

  return (
    <div className="stack" style={{ gap: 14 }}>
      {state?.token ? (
        <div className="alert alert-ok new-key" role="status">
          <div><strong>Key &ldquo;{state.name}&rdquo; created.</strong> Copy it now: it will not be shown again.</div>
          <div className="row" style={{ marginTop: 8, gap: 8 }}>
            <code className="mono token" data-testid="new-api-key">{state.token}</code>
            <CopyButton value={state.token} label="Copy key" />
          </div>
          <pre className="mono small example">{`curl -H "Authorization: Bearer ${state.token}" ${base}/api/v1/organizations`}</pre>
        </div>
      ) : null}
      <form ref={form} action={action} className="stack" style={{ gap: 12 }} onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}>
        <div className="form-grid">
          <div><label htmlFor="key-name">Name</label><input id="key-name" name="name" type="text" maxLength={80} required placeholder="RMM sync, PowerShell reporting" /></div>
          <div><label htmlFor="key-expires">Expires</label>
            <select id="key-expires" name="expires" defaultValue="365">
              <option value="30">In 30 days</option><option value="90">In 90 days</option><option value="180">In 6 months</option>
              <option value="365">In 1 year</option><option value="730">In 2 years</option><option value="never">Never</option>
            </select></div>
        </div>
        <fieldset className="plain">
          <legend>Permissions</legend>
          {scopes.map((s) => (
            <label key={s.key} className="check block"><input type="checkbox" name="scopes" value={s.key} defaultChecked={s.key === "read"} />
              <span><strong>{s.label}</strong> <span className="muted small">{s.help}</span></span></label>
          ))}
        </fieldset>
        <fieldset className="plain">
          <legend>Organizations</legend>
          <label className="check block"><input type="radio" name="orgMode" value="all" checked={mode === "all"} onChange={() => setMode("all")} />Every organization, including ones added later (never personal vaults)</label>
          <label className="check block"><input type="radio" name="orgMode" value="some" checked={mode === "some"} onChange={() => setMode("some")} />Only these:</label>
          {mode === "some" ? (
            <div className="org-checks">
              {orgs.map((o) => <label key={o.id} className="check"><input type="checkbox" name="orgIds" value={o.id} />{o.name}</label>)}
            </div>
          ) : null}
        </fieldset>
        <div className="form-foot" style={{ marginTop: 0 }}>
          <button type="submit" className="btn btn-primary" disabled={pending}><KeyRound size={14} />{pending ? "Creating..." : "Create key"}</button>
        </div>
        {state?.error ? <div className="alert alert-error" role="alert">{state.error}</div> : null}
      </form>
    </div>
  );
}
