import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.MUNKIVAULT_MASTER_KEY = randomBytes(32).toString("base64");

import { base32Encode, canonicalOtp, decryptSecret, encryptSecret, hashPassword, otpCode, parseOtp, totp, verifyPassword } from "../src/lib/crypto";
import { diffLines } from "../src/lib/diff";
import { daysUntil, urgency } from "../src/lib/format";
import { DEFAULT_SETTINGS, MISREAD, READABLE_SYMBOLS, SETS, entropyBits, generate, generateMany, pool, strength, type GeneratorSettings } from "../src/lib/password";
import { READABLE_WORDS, WORDS } from "../src/lib/wordlist";

test("secrets round-trip and ciphertext is unique per write", () => {
  const a = encryptSecret("correct horse");
  const b = encryptSecret("correct horse");
  assert.notEqual(a, b);
  assert.equal(decryptSecret(a), "correct horse");
  assert.ok(!a.includes("correct"));
});

test("tampered ciphertext is rejected", () => {
  const parts = encryptSecret("secret").split(":");
  parts[3] = Buffer.from("other!").toString("base64");
  assert.throws(() => decryptSecret(parts.join(":")));
});

test("a different master key cannot decrypt", () => {
  const payload = encryptSecret("secret");
  const original = process.env.MUNKIVAULT_MASTER_KEY;
  process.env.MUNKIVAULT_MASTER_KEY = randomBytes(32).toString("base64");
  assert.throws(() => decryptSecret(payload));
  process.env.MUNKIVAULT_MASTER_KEY = original;
});

test("password hashes verify and reject", async () => {
  const hash = await hashPassword("a long enough password");
  assert.ok(await verifyPassword("a long enough password", hash));
  assert.ok(!(await verifyPassword("a long enough passwore", hash)));
  assert.ok(!(await verifyPassword("anything", null)));
});

test("TOTP matches the RFC 6238 SHA-1 vector", () => {
  const seed = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  assert.equal(totp(seed, 59_000).code, "287082");
  assert.equal(totp(seed, 1111111109_000).code, "081804");
  assert.equal(canonicalOtp(`otpauth://totp/x?secret=${seed.toLowerCase()}&issuer=y`), seed);
  assert.throws(() => canonicalOtp("not base32!"));
});

test("line diff reports additions and removals", () => {
  const ops = diffLines("a\nb\nc", "a\nc\nd").map((l) => `${l.op}:${l.text}`);
  assert.deepEqual(ops, ["same:a", "del:b", "same:c", "add:d"]);
  assert.deepEqual(diffLines("", "x"), [{ op: "add", text: "x" }]);
});

const withPw = (p: Partial<GeneratorSettings["password"]>): GeneratorSettings => ({ ...DEFAULT_SETTINGS, kind: "password", password: { ...DEFAULT_SETTINGS.password, ...p } });

test("passwords honour length, character sets, misread and exclusions", () => {
  for (let i = 0; i < 300; i++) {
    const pw = generate(withPw({ length: 16 }));
    assert.equal(pw.length, 16);
    assert.ok(![...pw].some((c) => MISREAD.includes(c)), pw);
    for (const set of pool(withPw({}).password).required) assert.ok([...pw].some((c) => set.includes(c)), pw);
  }
  assert.match(generate(withPw({ lower: false, upper: false, symbols: false, length: 12, skipMisread: false })), /^\d{12}$/);
  assert.equal(generate(withPw({ lower: false, upper: false, symbols: false, digits: false })), "");
  // "Never use" wins over "also include"; "also include" adds characters that are allowed, not required.
  const s = withPw({ lower: false, upper: false, digits: true, symbols: false, skipMisread: false, include: "xy", exclude: "y0", length: 40 });
  const seen = new Set(generateMany({ ...s, count: 50 }).join(""));
  assert.ok(seen.has("x") && !seen.has("y") && !seen.has("0"));
});

test("never repeat caps the length and repeats nothing", () => {
  const s = withPw({ lower: false, upper: false, symbols: false, digits: true, noRepeat: true, skipMisread: false, length: 30 });
  for (let i = 0; i < 50; i++) { const pw = generate(s); assert.equal(pw.length, 10); assert.equal(new Set(pw).size, 10); }
});

test("passphrases and readable passwords follow their rules", () => {
  const pp: GeneratorSettings = { ...DEFAULT_SETTINGS, kind: "passphrase", passphrase: { words: 5, separator: ".", caps: "title", digits: 2, symbol: true } };
  for (let i = 0; i < 100; i++) {
    const v = generate(pp);
    const m = v.match(/^((?:[A-Z][a-z]+\.){4}[A-Z][a-z]+)(\d{2})([!@#$%&*?])$/);
    assert.ok(m, v);
    for (const w of m![1].split(".")) assert.ok(WORDS.includes(w.toLowerCase()), w);
  }
  for (let i = 0; i < 200; i++) {
    const v = generate({ ...DEFAULT_SETTINGS, kind: "readable" });
    assert.ok(/[A-Z]/.test(v) && /\d/.test(v) && [...READABLE_SYMBOLS].some((c) => v.includes(c)), v);
    const words = v.replace(/[^A-Za-z]+/g, " ").trim().toLowerCase();
    assert.ok(words.length >= 8, v);
  }
  assert.equal(generateMany({ ...DEFAULT_SETTINGS, count: 7 }).length, 7);
});

test("entropy and strength", () => {
  assert.equal(entropyBits({ ...DEFAULT_SETTINGS, kind: "passphrase", passphrase: { ...DEFAULT_SETTINGS.passphrase, words: 6 } }), 66);
  const size = pool(withPw({}).password).all.length;
  assert.ok(Math.abs(entropyBits(withPw({ length: 20 })) - 20 * Math.log2(size)) < 1e-9);
  const readable = entropyBits({ ...DEFAULT_SETTINGS, kind: "readable" });
  assert.ok(readable > 34 && readable < 37, String(readable));
  assert.equal(READABLE_WORDS.length, 800); assert.equal(WORDS.length, 2048);
  assert.equal(strength(30).label, "Weak"); assert.equal(strength(30).crack, "Guessed instantly.");
  assert.equal(strength(66).label, "Strong"); assert.equal(strength(110).label, "Very strong");
  assert.match(strength(110).crack, /universe/);
  assert.equal(SETS.symbols.includes(" "), false);
});

test("expiry urgency thresholds", () => {
  const now = new Date("2026-06-15T10:00:00Z");
  assert.equal(daysUntil("2026-06-15", now), 0);
  assert.equal(daysUntil("2026-06-14", now), -1);
  assert.equal(urgency(-1), "expired");
  assert.equal(urgency(14), "critical");
  assert.equal(urgency(45), "warning");
  assert.equal(urgency(46), "ok");
});

test("TOTP matches the RFC 6238 SHA-256 and SHA-512 vectors (8 digits)", () => {
  const k256 = base32Encode(Buffer.from("12345678901234567890123456789012"));
  const k512 = base32Encode(Buffer.from("1234567890123456789012345678901234567890123456789012345678901234"));
  const vectors: [number, string, string][] = [[59, "46119246", "90693936"], [1111111109, "68084774", "25091201"], [20000000000, "77737706", "47863826"]];
  for (const [t, c256, c512] of vectors) {
    assert.equal(otpCode(k256, t * 1000, { algorithm: "SHA256", digits: 8 }).code, c256);
    assert.equal(otpCode(k512, t * 1000, { algorithm: "SHA512", digits: 8 }).code, c512);
  }
  // Settings carried inside an otpauth link survive storage.
  const stored = canonicalOtp(`otpauth://totp/Acme:me@acme.test?secret=${k256}&algorithm=SHA256&digits=8&period=30&issuer=Acme`);
  assert.equal(otpCode(stored, 59_000).code, "46119246");
});

test("otpauth links are parsed and validated", () => {
  const seed = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  const c = parseOtp(`otpauth://totp/Microsoft:alex%40contoso.com?secret=${seed}&issuer=Microsoft&period=60`);
  assert.deepEqual([c.issuer, c.account, c.period, c.digits, c.algorithm], ["Microsoft", "alex@contoso.com", 60, 6, "SHA1"]);
  assert.equal(parseOtp(`otpauth://totp/GitHub?secret=${seed}`).account, "GitHub");
  assert.throws(() => parseOtp(`otpauth://hotp/x?secret=${seed}&counter=1`), /HOTP/);
  assert.throws(() => parseOtp("otpauth-migration://offline?data=abc"), /Google Authenticator export/);
  assert.throws(() => parseOtp(`otpauth://totp/x?secret=${seed}&digits=4`), /6 to 8/);
  assert.throws(() => parseOtp("GEZDG"), /too short/);
  const now = 1_700_000_000_000;
  const a = otpCode(seed, now), b = otpCode(seed, now + 30_000);
  assert.equal(a.next, b.code);
  assert.ok(a.remaining >= 1 && a.remaining <= 30);
});

test("password health rules", async () => {
  const { checkPassword } = await import("../src/lib/password-health");
  for (const weak of ["Password1", "password!", "Summer2024!", "Winter-25", "qwerty123", "abc", "Tr0ub4dor", "aaaaaaaaaaaaaaaaaa", "Admin123", "letmein"]) {
    assert.equal(checkPassword(weak).weak, true, weak);
  }
  for (const ok of ["correct-horse-battery-staple", "k7#Rq2!vLp9@Xz4m", "Veeam-Backup-Tango-41"]) assert.equal(checkPassword(ok).weak, false, ok);
  assert.match(checkPassword("Summer2024!").reason!, /season/);
});

// ---------- Keeper import ----------
import { parseCsv, parseKeeper } from "../src/lib/keeper";
import { parseDelimited, viewable } from "../src/lib/viewer";

test("Keeper JSON: types, folders, one-time codes and leftover fields", () => {
  const out = parseKeeper("k.json", JSON.stringify({ records: [
    { title: "Login", login: "u", password: "p", login_url: "https://x", custom_fields: { "$oneTimeCode::1": "otpauth://totp/a?secret=JBSWY3DPEHPK3PXP", "$text:Site::1": "Head office", "$secret:API token::1": "t0k" },
      folders: [{ shared_folder: "Clients\\Contoso", folder: "M365" }, { folder: "Other" }] },
    { title: "Card", $type: "bankCard", custom_fields: { "$paymentCard::1": { cardNumber: "4111", cardExpirationDate: "2/2027", cardSecurityCode: "999" } } },
    { title: "Note", $type: "encryptedNotes", notes: "the secret text" },
  ] }));
  assert.equal(out.entries.length, 3);
  assert.equal(out.multiFolder, 1);
  const [login, card, note] = out.entries;
  assert.deepEqual(login.path, ["Clients", "Contoso", "M365"]);
  assert.equal(login.kind, "credentials");
  assert.match(login.values.totp, /^otpauth:/);
  assert.match(login.values.notes, /Site:\*\* Head office/);
  assert.deepEqual(login.extraSecrets, [["API token", "t0k"]]);
  assert.equal(card.type, "credit_card"); assert.equal(card.values.expiresAt, "2027-02-28"); assert.equal(card.values.cvv, "999");
  assert.equal(note.type, "secret"); assert.equal(note.values.secret, "the secret text"); assert.equal(note.values.notes, undefined);
});

test("Keeper CSV: quoted commas, quotes and line breaks", () => {
  assert.deepEqual(parseCsv('a,"b, c","say ""hi""","x\ny"\n1,2'), [["a", "b, c", 'say "hi"', "x\ny"], ["1", "2"]]);
  const out = parseKeeper("k.csv", 'Folder,Title,Login,Password,Website Address,Notes,Shared Folder\nTeam,Router,admin,pw,http://r,,Shared\n');
  assert.equal(out.entries.length, 1);
  assert.deepEqual(out.entries[0].path, ["Shared", "Team"]);
  assert.equal(out.entries[0].values.password, "pw");
});

test("Keeper import refuses files that are not exports", () => {
  assert.throws(() => parseKeeper("k.json", "{nope"), /not valid JSON/);
  assert.throws(() => parseKeeper("k.json", '{"something":1}'), /No records found/);
});

test("attachment viewer: types come from the bytes, script-capable files are refused", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  assert.deepEqual(viewable("whatever.bin", png), { kind: "image", contentType: "image/png" });
  assert.equal(viewable("a.pdf", new TextEncoder().encode("%PDF-1.7\n"))?.kind, "pdf");
  assert.equal(viewable("notes.md", new TextEncoder().encode("# Hi"))?.kind, "markdown");
  assert.equal(viewable("leases.csv", new TextEncoder().encode("a,b"))?.kind, "csv");
  assert.equal(viewable("fw.conf", new TextEncoder().encode("set x"))?.kind, "text");
  assert.equal(viewable("page.html", new TextEncoder().encode("<script>")), null);
  assert.equal(viewable("logo.svg", new TextEncoder().encode("<svg/>")), null);
  assert.equal(viewable("fake.png", new TextEncoder().encode("<svg onload=x/>")), null);
  assert.equal(viewable("bin.txt", new Uint8Array([0x41, 0, 0x42])), null);
  assert.deepEqual(parseDelimited('ip,host\n1,"PC, two"\r\n2,"say ""hi"""', ","), [["ip", "host"], ["1", "PC, two"], ["2", 'say "hi"']]);
});

test("minimum length for weak passwords follows the setting", async () => {
  const { checkPassword } = await import("../src/lib/password-health");
  assert.equal(checkPassword("Xq7#mP2!kL").weak, false);
  assert.equal(checkPassword("Xq7#mP2!kL", 14).weak, true);
  assert.match(checkPassword("Xq7#mP2!kL", 14).reason!, /Only 10 characters/);
});

test("script file names: safe title plus the language's extension", async () => {
  const { scriptFileName, languageLabel } = await import("../src/lib/scripts");
  assert.equal(scriptFileName("Unlock AD user", "powershell"), "Unlock-AD-user.ps1");
  assert.equal(scriptFileName("Backup: nightly/../rsync", "bash"), "Backup-nightly..rsync.sh");
  assert.equal(scriptFileName("***", "python"), "script.py");
  assert.equal(scriptFileName("Notes", "other"), "Notes.txt");
  assert.equal(languageLabel("cmd"), "Batch / CMD");
  assert.equal(languageLabel(undefined), "Other");
});
