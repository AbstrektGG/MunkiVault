"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq, gt, lt } from "drizzle-orm";
import { db } from "@/db";
import { loginChallenges, users } from "@/db/schema";
import { clearLoginFailures, createSession, destroyUserSessions, loginBlocked, recordLoginFailure, requireUser, secureCookies } from "@/lib/auth";
import { audit } from "@/lib/access";
import { decryptSecret, encryptSecret, randomToken, sha256, verifyPassword } from "@/lib/crypto";
import { newRecoveryCodes, newSecret, useRecoveryCode, verifyTotp } from "@/lib/twofactor";
import type { FormState } from "./actions";
import { COOKIE_PATH } from "@/lib/base-path";
import { blockInDemo, DEMO_REFUSAL, isDemo } from "@/lib/demo";

export type SetupState = { error?: string; recovery?: string[] } | null;

// Step 1 of setup: a fresh secret is stored (not yet active) and shown as a QR code.
export async function beginTotpSetup() {
  blockInDemo(); // The shared demo must not allow this (lib/demo.ts).
  const user = await requireUser();
  if (!user.passwordHash) throw new Error("Two-factor sign-in is for local passwords; your single sign-on provider handles MFA.");
  if (user.totpEnabled) return;
  await db.update(users).set({ totpSecret: encryptSecret(newSecret()), totpLastStep: null }).where(eq(users.id, user.id));
}

// Step 2: the first code from the app proves it is set up; recovery codes are shown once.
export async function confirmTotpSetupAction(_prev: SetupState, form: FormData): Promise<SetupState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  const user = await requireUser();
  if (user.totpEnabled) return { error: "Two-factor sign-in is already on." };
  if (!user.totpSecret) return { error: "Start the setup again." };
  const step = verifyTotp(decryptSecret(user.totpSecret), String(form.get("code") ?? ""), null);
  if (step === null) return { error: "That code is not right. Check the time on your phone and try the newest code." };
  const { plain, hashed } = newRecoveryCodes();
  await db.update(users).set({ totpEnabled: true, totpLastStep: step, recoveryCodes: hashed }).where(eq(users.id, user.id));
  await audit(user, "user.2fa_enabled");
  return { recovery: plain };
}

async function checkCurrentCode(user: typeof users.$inferSelect, code: string): Promise<boolean> {
  if (!user.totpSecret) return false;
  const step = verifyTotp(decryptSecret(user.totpSecret), code, user.totpLastStep);
  if (step === null) return false;
  await db.update(users).set({ totpLastStep: step }).where(eq(users.id, user.id));
  return true;
}

export async function regenerateRecoveryAction(_prev: SetupState, form: FormData): Promise<SetupState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  const user = await requireUser();
  if (!user.totpEnabled) return { error: "Two-factor sign-in is off." };
  if (!(await checkCurrentCode(user, String(form.get("code") ?? "")))) return { error: "Enter a current code from your authenticator app." };
  const { plain, hashed } = newRecoveryCodes();
  await db.update(users).set({ recoveryCodes: hashed }).where(eq(users.id, user.id));
  await audit(user, "user.2fa_recovery_regenerated");
  return { recovery: plain };
}

export async function disableTotpAction(_prev: FormState, form: FormData): Promise<FormState> {
  if (isDemo()) return { error: DEMO_REFUSAL }; // The shared demo must not allow this (lib/demo.ts).
  const user = await requireUser();
  if (!(await verifyPassword(String(form.get("password") ?? ""), user.passwordHash))) return { error: "Your password is incorrect." };
  if (!(await checkCurrentCode(user, String(form.get("code") ?? "")))) return { error: "Enter a current code from your authenticator app." };
  await db.update(users).set({ totpEnabled: false, totpSecret: null, totpLastStep: null, recoveryCodes: [] }).where(eq(users.id, user.id));
  await audit(user, "user.2fa_disabled");
  return { ok: "Two-factor sign-in is off." };
}

// ---------- Sign-in, second step ----------

const COOKIE = "mv_2fa";

// Called by the password step when the account has two-factor on.
export async function startChallenge(userId: string) {
  const token = randomToken();
  await db.delete(loginChallenges).where(lt(loginChallenges.expiresAt, new Date()));
  await db.insert(loginChallenges).values({ id: sha256(token), userId, expiresAt: new Date(Date.now() + 5 * 60_000) });
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: secureCookies(), path: COOKIE_PATH, maxAge: 300 });
}

export async function pendingChallenge() {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [c] = await db.select().from(loginChallenges).where(and(eq(loginChallenges.id, sha256(token)), gt(loginChallenges.expiresAt, new Date()))).limit(1);
  return c ?? null;
}

export async function verifyChallengeAction(_prev: FormState, form: FormData): Promise<FormState> {
  const challenge = await pendingChallenge();
  if (!challenge) redirect("/login?error=" + encodeURIComponent("Your sign-in expired. Enter your password again."));
  const [user] = await db.select().from(users).where(eq(users.id, challenge.userId)).limit(1);
  if (!user || user.disabled || !user.totpEnabled) redirect("/login");
  const key = `2fa|${user.id}`;
  if (loginBlocked(key) || challenge.attempts >= 5) {
    await db.delete(loginChallenges).where(eq(loginChallenges.id, challenge.id));
    redirect("/login?error=" + encodeURIComponent("Too many wrong codes. Sign in again."));
  }
  const code = String(form.get("code") ?? "").trim();
  let ok = false, via = "authenticator code";
  if (/^\d[\d\s]{5,6}$/.test(code)) {
    const step = verifyTotp(decryptSecret(user.totpSecret!), code, user.totpLastStep);
    if (step !== null) { ok = true; await db.update(users).set({ totpLastStep: step }).where(eq(users.id, user.id)); }
  } else {
    const remaining = useRecoveryCode(user.recoveryCodes, code);
    if (remaining) { ok = true; via = `recovery code (${remaining.length} left)`; await db.update(users).set({ recoveryCodes: remaining }).where(eq(users.id, user.id)); }
  }
  if (!ok) {
    recordLoginFailure(key);
    await db.update(loginChallenges).set({ attempts: challenge.attempts + 1 }).where(eq(loginChallenges.id, challenge.id));
    await audit(user, "login.failed", { detail: "Wrong two-factor code" });
    return { error: "That code is not right." };
  }
  clearLoginFailures(key);
  await db.delete(loginChallenges).where(eq(loginChallenges.id, challenge.id));
  (await cookies()).delete({ name: COOKIE, path: COOKIE_PATH });
  await createSession(user.id);
  await audit(user, "login", { detail: `Password and ${via}` });
  redirect("/");
}

export async function cancelChallengeAction() {
  const c = await pendingChallenge();
  if (c) await db.delete(loginChallenges).where(eq(loginChallenges.id, c.id));
  (await cookies()).delete({ name: COOKIE, path: COOKIE_PATH });
  redirect("/login");
}

export async function adminReset2fa(userId: string) {
  blockInDemo(); // The shared demo must not allow this (lib/demo.ts).
  await db.update(users).set({ totpEnabled: false, totpSecret: null, totpLastStep: null, recoveryCodes: [] }).where(eq(users.id, userId));
  await destroyUserSessions(userId);
}
