import { redirect } from "next/navigation";
import { cancelChallengeAction, pendingChallenge, verifyChallengeAction } from "@/app/twofactor-actions";
import { Brand } from "@/components/Brand";
import { ActionForm, Submit } from "@/components/ui";

export const metadata = { title: "Two-factor sign-in" };
export const dynamic = "force-dynamic";

export default async function VerifyPage() {
  if (!(await pendingChallenge())) redirect("/login");
  return (
    <main className="auth">
      <div className="card auth-card">
        <Brand href="/login" />
        <h1>Enter your code</h1>
        <p className="muted" style={{ margin: "6px 0 16px" }}>Open your authenticator app and enter the 6-digit code for MunkiVault. Lost your phone? Enter one of your recovery codes instead.</p>
        <ActionForm action={verifyChallengeAction} className="stack">
          <div>
            <label htmlFor="code">Code</label>
            <input id="code" name="code" type="text" inputMode="text" autoComplete="one-time-code" autoFocus required maxLength={20} className="mono otp-input" placeholder="123456" />
          </div>
          <Submit className="btn btn-primary btn-block">Verify</Submit>
        </ActionForm>
        <form action={cancelChallengeAction} style={{ marginTop: 10 }}><button type="submit" className="btn btn-ghost btn-block">Cancel</button></form>
      </div>
    </main>
  );
}
