import "server-only";
import { createHash, randomBytes } from "node:crypto";
import QRCode from "qrcode";
import { base32Encode, otpCode } from "./crypto";
import { securitySettings } from "./settings";

export const required2fa = async () => (await securitySettings()).require2fa;
// Two-factor applies to local passwords; single sign-on accounts get MFA from their identity provider.
export const needs2faSetup = async (u: { passwordHash: string | null; totpEnabled: boolean }) => Boolean(u.passwordHash) && !u.totpEnabled && (await required2fa());

export const newSecret = () => base32Encode(randomBytes(20));

export function otpauthUri(secret: string, email: string) {
  return `otpauth://totp/MunkiVault:${encodeURIComponent(email)}?secret=${secret}&issuer=MunkiVault&algorithm=SHA1&digits=6&period=30`;
}

export const qrSvg = (text: string) => QRCode.toString(text, { type: "svg", margin: 1, errorCorrectionLevel: "M" });

// Accepts the code for the current 30-second step or one either side (clock drift), but never a
// step at or before `lastStep`, so a code cannot be used twice. Returns the step that matched.
export function verifyTotp(secret: string, code: string, lastStep: number | null): number | null {
  const clean = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(clean)) return null;
  const now = Date.now();
  for (const drift of [0, -1, 1]) {
    const t = now + drift * 30_000;
    const step = Math.floor(t / 30_000);
    if (lastStep !== null && step <= lastStep) continue;
    if (otpCode(secret, t).code === clean) return step;
  }
  return null;
}

const hashCode = (c: string) => createHash("sha256").update(c.toLowerCase().replace(/[^a-z0-9]/g, "")).digest("hex");

export function newRecoveryCodes(): { plain: string[]; hashed: string[] } {
  const plain = Array.from({ length: 10 }, () => { const h = randomBytes(5).toString("hex"); return `${h.slice(0, 5)}-${h.slice(5)}`; });
  return { plain, hashed: plain.map(hashCode) };
}

// Returns the remaining hashed codes if `code` was one of them, otherwise null.
export function useRecoveryCode(hashed: string[], code: string): string[] | null {
  const h = hashCode(code);
  return hashed.includes(h) ? hashed.filter((x) => x !== h) : null;
}
