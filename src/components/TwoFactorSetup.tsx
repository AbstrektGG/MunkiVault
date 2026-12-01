"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Copy, Download } from "lucide-react";
import { confirmTotpSetupAction, regenerateRecoveryAction, type SetupState } from "@/app/twofactor-actions";
import { copyText } from "@/lib/clipboard";
import { toast } from "./commands";

export function RecoveryCodes({ codes, done }: { codes: string[]; done?: string }) {
  const text = `MunkiVault recovery codes\nEach code works once.\n\n${codes.join("\n")}\n`;
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="alert alert-ok">Save these recovery codes somewhere safe, away from your phone. Each one signs you in once if you lose your authenticator. They will not be shown again.</div>
      <ol className="recovery-codes">{codes.map((c) => <li key={c} className="mono">{c}</li>)}</ol>
      <div className="row">
        <button type="button" className="btn" onClick={async () => { if (await copyText(codes.join("\n"))) toast("Recovery codes copied"); }}><Copy size={14} />Copy</button>
        <a className="btn" download="munkivault-recovery-codes.txt" href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`}><Download size={14} />Download</a>
        {done ? <Link href={done} className="btn btn-primary">I have saved them</Link> : null}
      </div>
    </div>
  );
}

export function ConfirmSetup() {
  const [state, action, pending] = useActionState<SetupState, FormData>(confirmTotpSetupAction, null);
  if (state?.recovery) return <RecoveryCodes codes={state.recovery} done="/" />;
  return (
    <form action={action} className="stack" style={{ gap: 10 }}>
      <div>
        <label htmlFor="code">Code from the app</label>
        <input id="code" name="code" type="text" inputMode="numeric" autoComplete="one-time-code" required maxLength={7} className="mono otp-input" placeholder="123456" />
      </div>
      {state?.error ? <div className="alert alert-error">{state.error}</div> : null}
      <div><button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Checking..." : "Turn on two-factor sign-in"}</button></div>
    </form>
  );
}

export function RegenerateRecovery() {
  const [state, action, pending] = useActionState<SetupState, FormData>(regenerateRecoveryAction, null);
  if (state?.recovery) return <RecoveryCodes codes={state.recovery} />;
  return (
    <form action={action} className="row" style={{ alignItems: "flex-end" }}>
      <div><label htmlFor="regen-code">Current code</label><input id="regen-code" name="code" type="text" inputMode="numeric" autoComplete="one-time-code" required maxLength={7} className="mono" style={{ width: 140 }} /></div>
      <button type="submit" className="btn" disabled={pending}>New recovery codes</button>
      {state?.error ? <div className="alert alert-error">{state.error}</div> : null}
    </form>
  );
}
