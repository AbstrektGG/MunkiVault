import postgres from "postgres";
import { randomBytes } from "node:crypto";
import { hashPassword } from "../lib/crypto";

// For an administrator who is locked out: gives an account a new temporary password, run on the
// server where the database is.
//
//   npm run reset-password -- you@example.com              (in Docker: docker compose exec app npm run reset-password -- you@example.com)
//   npm run reset-password -- you@example.com --clear-2fa  (also turns two-factor sign-in off, for a lost authenticator)
//
// Signs the account out everywhere, enables it if it was disabled, and records the reset in the
// audit log. Change the temporary password under Account once signed in.

for (const file of [".env.local", ".env"]) {
  if (process.env.DATABASE_URL) break;
  try { process.loadEnvFile(file); } catch { /* file not present */ }
}

async function main() {
  const args = process.argv.slice(2);
  const email = args.find((a) => !a.startsWith("--"))?.trim().toLowerCase();
  const clear2fa = args.includes("--clear-2fa");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    if (!email) {
      const admins = await sql<{ email: string }[]>`select email from users where role = 'admin' order by email`;
      console.log("Usage: npm run reset-password -- <email> [--clear-2fa]");
      console.log(admins.length ? `Administrators: ${admins.map((a) => a.email).join(", ")}` : "There are no accounts yet: open MunkiVault to create the first one.");
      process.exitCode = 1;
      return;
    }
    const [user] = await sql<{ id: string; email: string }[]>`select id, email from users where lower(email) = ${email}`;
    if (!user) throw new Error(`No account with the email ${email}`);
    const password = randomBytes(12).toString("base64url");
    const hash = await hashPassword(password);
    await sql.begin(async (tx) => {
      await tx`update users set password_hash = ${hash}, disabled = false where id = ${user.id}`;
      if (clear2fa) await tx`update users set totp_enabled = false, totp_secret = null, totp_last_step = null, recovery_codes = '{}' where id = ${user.id}`;
      await tx`delete from sessions where user_id = ${user.id}`;
      await tx`insert into audit_log (user_id, actor, action, entity_type, entity_id, detail)
        values (${user.id}, ${user.email}, 'users.password_reset', 'user', ${user.id},
          ${clear2fa ? "Password reset and two-factor turned off from the server command line" : "Password reset from the server command line"})`;
    });
    console.log(`Temporary password for ${user.email}: ${password}`);
    console.log(clear2fa ? "Two-factor sign-in is off for this account." : "Two-factor sign-in is unchanged (add --clear-2fa if the authenticator is lost too).");
    console.log("Sign in with it, then change it under Account.");
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
