import { redirect } from "next/navigation";
import { LogIn } from "lucide-react";
import { demoLoginAction, loginAction } from "@/app/actions";
import { isDemo, resetMinutes } from "@/lib/demo";
import { currentUser, hasAnyUser } from "@/lib/auth";
import { ssoSettings } from "@/lib/oidc";
import { Brand } from "@/components/Brand";
import { ActionForm, Submit } from "@/components/ui";
import { withBase } from "@/lib/base-path";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await currentUser()) redirect("/");
  if (isDemo()) return <DemoWelcome />;
  if (!(await hasAnyUser())) redirect("/setup");
  const { error } = await searchParams;
  const sso = await ssoSettings();
  return (
    <main className="auth">
      <div className="card auth-card">
        <Brand href="/login" />
        <h1 style={{ marginBottom: 16 }}>Sign in</h1>
        {error ? <div className="alert alert-error" role="alert" style={{ marginBottom: 14 }}>{error.slice(0, 200)}</div> : null}
        {sso ? (
          <>
            {/* A plain link on purpose: this must be a full navigation to the identity provider. */}
            <a className="btn btn-primary btn-block" href={withBase("/api/auth/sso/start")}><LogIn size={15} />Continue with {sso.name}</a>
            <div className="divider">or use a local account</div>
          </>
        ) : null}
        <ActionForm action={loginAction} className="stack">
          <div>
            <label htmlFor="email">Email</label>
            <input id="email" name="email" type="email" autoComplete="username" required autoFocus={!sso} />
          </div>
          <div>
            <label htmlFor="password">Password</label>
            <input id="password" name="password" type="password" autoComplete="current-password" required />
          </div>
          <Submit className={`btn btn-block ${sso ? "" : "btn-primary"}`}>Sign in</Submit>
        </ActionForm>
      </div>
    </main>
  );
}

// The demo has no passwords: one button signs you in as the shared demo administrator. Only our own
// MunkiWho tenant, signed in, ever reaches this page (src/middleware.ts).
function DemoWelcome() {
  return (
    <main className="auth">
      <div className="card auth-card" style={{ maxWidth: 460 }}>
        <Brand href="/login" />
        <div className="eyebrow">Live demo</div>
        <h1 style={{ marginBottom: 10 }}>Try MunkiVault</h1>
        <p className="muted" style={{ marginBottom: 18 }}>
          A working vault for two made-up customers: systems, passwords, one-time codes, certificates and runbooks.
          Look around, reveal a password, add an entry. Everything here is invented.
        </p>
        <form action={demoLoginAction}><Submit className="btn btn-primary btn-block">Enter the demo</Submit></form>
        <ul className="plain-list muted small" style={{ marginTop: 18 }}>
          <li>Shared with everyone on your team who opens it, so do not type anything real.</li>
          <li>Wiped and filled again every {resetMinutes()} minutes.</li>
          <li>Uploads, alerts, single sign-on and account settings are turned off.</li>
        </ul>
      </div>
    </main>
  );
}
