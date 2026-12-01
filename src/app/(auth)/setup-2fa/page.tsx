import Link from "next/link";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { beginTotpSetup } from "@/app/twofactor-actions";
import { requireUser } from "@/lib/auth";
import { decryptSecret } from "@/lib/crypto";
import { otpauthUri, qrSvg, required2fa } from "@/lib/twofactor";
import { Brand } from "@/components/Brand";
import { ConfirmSetup } from "@/components/TwoFactorSetup";

export const metadata = { title: "Set up two-factor sign-in" };
export const dynamic = "force-dynamic";

export default async function SetupTwoFactor() {
  let user = await requireUser();
  if (!user.passwordHash) redirect("/account");
  if (user.totpEnabled) redirect("/account");
  if (!user.totpSecret) {
    await beginTotpSetup();
    [user] = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
  }
  const secret = decryptSecret(user.totpSecret!);
  const mandatory = await required2fa();
  const svg = await qrSvg(otpauthUri(secret, user.email));
  return (
    <main className="auth">
      <div className="card auth-card" style={{ maxWidth: 480 }}>
        <Brand href="/" />
        <h1>Set up two-factor sign-in</h1>
        {mandatory ? <p className="alert alert-ok" style={{ margin: "10px 0" }}>Your administrator requires two-factor sign-in for accounts with a password.</p> : null}
        <ol className="setup-steps">
          <li>Open an authenticator app on your phone (Microsoft Authenticator, Google Authenticator, 1Password, Authy...) and add an account.</li>
          <li>
            Scan this QR code:
            {/* Generated on the server from our own otpauth link. */}
            <div className="qr" dangerouslySetInnerHTML={{ __html: svg }} />
            <div className="muted small">Cannot scan it? Enter this key manually (time-based, 6 digits, every 30 seconds):</div>
            <div className="mono setup-key">{secret.match(/.{1,4}/g)!.join(" ")}</div>
          </li>
          <li>Enter the 6-digit code the app shows.</li>
        </ol>
        <ConfirmSetup />
        {!mandatory ? <p style={{ marginTop: 14 }}><Link href="/account" className="small">Not now</Link></p> : null}
      </div>
    </main>
  );
}
