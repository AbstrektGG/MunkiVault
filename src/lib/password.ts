// Password generator. Runs in the browser with the Web Crypto API. Every random choice uses
// rejection sampling, so each character or word is drawn uniformly.
import { READABLE_WORDS, WORDS } from "./wordlist";

export type Kind = "password" | "passphrase" | "readable";
export type PasswordOptions = {
  length: number; lower: boolean; upper: boolean; digits: boolean; symbols: boolean;
  skipMisread: boolean; noRepeat: boolean; include: string; exclude: string;
};
export type PassphraseOptions = { words: number; separator: string; caps: "lower" | "title" | "upper" | "first"; digits: number; symbol: boolean };
export type GeneratorSettings = { kind: Kind; password: PasswordOptions; passphrase: PassphraseOptions; count: number };

export const SETS = {
  lower: "abcdefghijklmnopqrstuvwxyz",
  upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  digits: "0123456789",
  symbols: "!#$%&()*+-:;<=>?@[]^_{|}~",
} as const;
// Characters people misread or mistype when a password is read out or copied by hand.
export const MISREAD = "Il1|O0oB8S5Z2`'\".,;:";
export const PASSPHRASE_SYMBOLS = "!@#$%&*?";
export const READABLE_SYMBOLS = "!@#$%&*-+=?";
export const SEPARATORS: [string, string][] = [["-", "Dash a-b"], [" ", "Space a b"], [".", "Period a.b"], ["_", "Underscore a_b"], [",", "Comma a,b"], ["", "None ab"]];
export const CAPS: [PassphraseOptions["caps"], string][] = [["lower", "lowercase"], ["title", "Each Word Capitalised"], ["first", "First word capitalised"], ["upper", "UPPERCASE"]];

export const DEFAULT_SETTINGS: GeneratorSettings = {
  kind: "password",
  password: { length: 20, lower: true, upper: true, digits: true, symbols: true, skipMisread: true, noRepeat: false, include: "", exclude: "" },
  passphrase: { words: 6, separator: "-", caps: "lower", digits: 0, symbol: false },
  count: 1,
};

function randomIndex(max: number): number {
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % max;
  }
}
const pick = <T,>(list: ArrayLike<T>) => list[randomIndex(list.length)];
function shuffle<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = randomIndex(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const unique = (s: string) => [...new Set(s)].join("");

// The character groups in use: each enabled set (at least one of each is required) plus any
// "also include" characters (allowed, not required). "Never use" removes characters from everything.
export function pool(o: PasswordOptions): { required: string[]; all: string } {
  const drop = new Set([...o.exclude, ...(o.skipMisread ? MISREAD : "")]);
  const clean = (s: string) => [...s].filter((c) => !drop.has(c) && c.trim()).join("");
  const required = (["lower", "upper", "digits", "symbols"] as const).filter((k) => o[k]).map((k) => clean(SETS[k])).filter(Boolean);
  const extraDrop = new Set(o.exclude);
  const extra = [...o.include].filter((c) => !extraDrop.has(c) && c.trim()).join("");
  return { required, all: unique(required.join("") + extra) };
}

export const maxLength = (o: PasswordOptions) => (o.noRepeat ? Math.min(128, pool(o).all.length) : 128);
const effectiveLength = (o: PasswordOptions) => Math.max(1, Math.min(Math.floor(o.length), maxLength(o)));

function generatePassword(o: PasswordOptions): string {
  const { required, all } = pool(o);
  if (!all) return "";
  const length = effectiveLength(o);
  const mustCover = required.length <= length;
  // Redraw until every required set appears; this keeps the result uniform over valid passwords.
  for (let attempt = 0; attempt < 10_000; attempt++) {
    const chars = o.noRepeat ? shuffle([...all]).slice(0, length) : Array.from({ length }, () => pick(all));
    if (!mustCover || required.every((set) => chars.some((c) => set.includes(c)))) return chars.join("");
  }
  return "";
}

function capitalise(word: string, how: PassphraseOptions["caps"], index: number) {
  if (how === "upper") return word.toUpperCase();
  if (how === "title" || (how === "first" && index === 0)) return word[0].toUpperCase() + word.slice(1);
  return word;
}

function generatePassphrase(o: PassphraseOptions): string {
  const words = Array.from({ length: o.words }, (_, i) => capitalise(pick(WORDS), o.caps, i));
  const digits = Array.from({ length: o.digits }, () => pick("0123456789")).join("");
  return words.join(o.separator) + digits + (o.symbol ? pick(PASSPHRASE_SYMBOLS) : "");
}

// Two words, one symbol and a number 0 to 99, shuffled, with at least one word capitalised.
function generateReadable(): string {
  const words = [pick(READABLE_WORDS), pick(READABLE_WORDS)];
  const which = randomIndex(3); // first, second or both
  const caps = words.map((w, i) => (which === 2 || which === i ? w[0].toUpperCase() + w.slice(1) : w));
  return shuffle([...caps, pick(READABLE_SYMBOLS), String(randomIndex(100))]).join("");
}

export function generate(s: GeneratorSettings): string {
  if (s.kind === "passphrase") return generatePassphrase(s.passphrase);
  if (s.kind === "readable") return generateReadable();
  return generatePassword(s.password);
}

export function generateMany(s: GeneratorSettings): string[] {
  return Array.from({ length: Math.max(1, Math.min(50, s.count)) }, () => generate(s));
}

// Entropy in bits of the generator as configured (not of one particular result).
export function entropyBits(s: GeneratorSettings): number {
  if (s.kind === "passphrase") {
    const p = s.passphrase;
    return p.words * Math.log2(WORDS.length) + p.digits * Math.log2(10) + (p.symbol ? Math.log2(PASSPHRASE_SYMBOLS.length) : 0);
  }
  if (s.kind === "readable") {
    return 2 * Math.log2(READABLE_WORDS.length) + Math.log2(READABLE_SYMBOLS.length) + Math.log2(100) + Math.log2(3) + Math.log2(24);
  }
  const n = pool(s.password).all.length;
  if (!n) return 0;
  const k = effectiveLength(s.password);
  if (s.password.noRepeat) { let bits = 0; for (let i = 0; i < k; i++) bits += Math.log2(n - i); return bits; }
  return k * Math.log2(n);
}

export const GUESSES_PER_SECOND = 1e10;

export function strength(bits: number): { label: "Weak" | "Fair" | "Strong" | "Very strong"; tone: "weak" | "fair" | "strong" | "great"; crack: string } {
  const seconds = Math.pow(2, Math.max(0, bits - 1)) / GUESSES_PER_SECOND; // on average half the possibilities
  const year = 365.25 * 86_400;
  const crack = seconds < 1 ? "Guessed instantly."
    : seconds < 3600 ? "Guessed in under an hour."
    : seconds < 86_400 ? "Guessed within a day."
    : seconds < year ? "Guessed within a year."
    : seconds < 1000 * year ? `Around ${Math.round(seconds / year).toLocaleString("en")} years to guess.`
    : seconds < 13.8e9 * year ? "Would take thousands of years or more to guess."
    : "Would take longer than the universe has existed to guess.";
  if (bits < 45) return { label: "Weak", tone: "weak", crack };
  if (bits < 65) return { label: "Fair", tone: "fair", crack };
  if (bits < 85) return { label: "Strong", tone: "strong", crack };
  return { label: "Very strong", tone: "great", crack };
}
