// Rules for judging a stored password. Pure functions, unit tested.

// A short list of the passwords and patterns attackers try first.
const COMMON = new Set([
  "password", "password1", "password123", "passw0rd", "p@ssw0rd", "p@ssword", "123456", "1234567", "12345678", "123456789", "1234567890",
  "qwerty", "qwerty123", "qwertyuiop", "abc123", "111111", "000000", "letmein", "welcome", "welcome1", "welcome123", "admin", "admin123",
  "administrator", "root", "toor", "changeme", "changeme1", "default", "login", "master", "monkey", "dragon", "iloveyou", "football",
  "baseball", "superman", "trustno1", "sunshine", "princess", "shadow", "michael", "secret", "test", "test123", "guest", "user", "temp",
  "temp123", "1q2w3e4r", "1qaz2wsx", "zaq12wsx", "asdfghjkl", "letmein1", "summer", "winter", "spring", "autumn", "cisco", "ubnt",
]);
const SEASON_YEAR = /^(spring|summer|autumn|fall|winter|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-_.!@#]?\d{2,4}[!@#$]*$/i;
const KEYBOARD_RUNS = ["qwertyuiop", "asdfghjkl", "zxcvbnm", "1234567890", "abcdefghijklmnopqrstuvwxyz"];

export type PasswordCheck = { bits: number; weak: boolean; reason?: string };

/** Judges a password. minLength is Settings, Password health (10 unless changed). */
export function checkPassword(pw: string, minLength = 10): PasswordCheck {
  const lower = pw.toLowerCase();
  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26;
  if (/[A-Z]/.test(pw)) pool += 26;
  if (/\d/.test(pw)) pool += 10;
  if (/[^A-Za-z0-9]/.test(pw)) pool += 33;
  // Repeated characters add little: count distinct characters, capped by length.
  const bits = Math.round(Math.min(pw.length, new Set(pw).size + 2) * Math.log2(Math.max(pool, 1)));
  const stripped = lower.replace(/[^a-z0-9]/g, "").replace(/\d+$/, "");
  if (!pw) return { bits: 0, weak: true, reason: "Empty" };
  if (SEASON_YEAR.test(pw)) return { bits, weak: true, reason: "A season or month with a year" };
  if (COMMON.has(lower) || COMMON.has(stripped) || COMMON.has(lower.replace(/[!@#$.]+$/, ""))) return { bits, weak: true, reason: "A common password" };
  if (KEYBOARD_RUNS.some((run) => run.length >= 6 && lower.length >= 6 && run.includes(lower.replace(/\d+$/, "")))) return { bits, weak: true, reason: "A keyboard or alphabet run" };
  if (pw.length < minLength) return { bits, weak: true, reason: `Only ${pw.length} characters` };
  if (bits < 50) return { bits, weak: true, reason: "Too few different characters" };
  return { bits, weak: false };
}

