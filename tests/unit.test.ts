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

// ---------- Bitwarden / Vaultwarden import ----------
import { createCipheriv, createHmac, randomBytes } from "node:crypto";
import { bitwardenKdf, parseBitwarden } from "../src/lib/bitwarden";

test("Bitwarden key derivation matches the Bitwarden SDK's own test values", async () => {
  // bitwarden/sdk-internal: crates/bitwarden-crypto/src/keys/kdf.rs, test_master_key_derive_*.
  const pbkdf2 = await bitwardenKdf("67t9b5g67$%Dh89n", "test_key", { type: 0, iterations: 10000 });
  assert.deepEqual([...pbkdf2], [31, 79, 104, 226, 150, 71, 177, 90, 194, 80, 172, 209, 17, 129, 132, 81, 138, 167, 69, 167, 254, 149, 2, 27, 39, 197, 64, 42, 22, 195, 86, 75]);
  const argon = await bitwardenKdf("67t9b5g67$%Dh89n", "test_key", { type: 1, iterations: 4, memory: 32, parallelism: 2 });
  assert.deepEqual([...argon], [207, 240, 225, 177, 162, 19, 163, 76, 98, 106, 179, 175, 224, 9, 17, 240, 20, 147, 237, 47, 246, 150, 141, 184, 62, 225, 131, 242, 51, 53, 225, 242]);
});

const bwExport = {
  encrypted: false,
  folders: [{ id: "f1", name: "Clients/Acme" }],
  items: [
    { type: 1, name: "Acme firewall", folderId: "f1", notes: "Rack 2", login: { username: "admin", password: "pw1", totp: "otpauth://totp/x?secret=JBSWY3DPEHPK3PXP",
      uris: [{ uri: "https://fw.acme.test" }, { uri: "https://fw2.acme.test" }] },
      fields: [{ name: "API token", value: "tok", type: 1 }, { name: "Site", value: "Sydney", type: 0 }, { name: "Managed", value: "true", type: 2 }, { name: "x", value: null, type: 3 }] },
    { type: 2, name: "Alarm codes", notes: "1234" },
    { type: 3, name: "Company Visa", card: { cardholderName: "Acme Pty", brand: "Visa", number: "4111111111111111", expMonth: "2", expYear: "2028", code: "123" } },
    { type: 4, name: "Director", identity: { firstName: "Sam", lastName: "Lee", email: "sam@acme.test", phone: "0400", city: "Sydney", passportNumber: "PA123" } },
    { type: 5, name: "Deploy key", sshKey: { privateKey: "-----BEGIN-----", publicKey: "ssh-ed25519 AAA", keyFingerprint: "SHA256:x" } },
    { type: 1, name: "Old", deletedDate: "2026-01-01", login: {} },
  ],
};

test("Bitwarden JSON: every item type, nested folders, extra fields, trash left out", async () => {
  const out = await parseBitwarden("bw.json", JSON.stringify(bwExport));
  assert.equal(out.entries.length, 5);
  const [login, note, card, identity, ssh] = out.entries;
  assert.equal(login.kind, "credentials");
  assert.deepEqual(login.path, ["Clients", "Acme"]);
  assert.equal(login.values.url, "https://fw.acme.test");
  assert.match(login.values.totp, /^otpauth:/);
  assert.match(login.values.notes, /Rack 2[\s\S]*Website 2:\*\* https:\/\/fw2\.acme\.test[\s\S]*Site:\*\* Sydney[\s\S]*Managed:\*\* Yes/);
  assert.deepEqual(login.extraSecrets, [["API token", "tok"]]);
  assert.equal(note.type, "secret"); assert.equal(note.values.secret, "1234"); assert.equal(note.values.notes, undefined);
  assert.equal(card.type, "credit_card"); assert.equal(card.values.expiresAt, "2028-02-29"); assert.equal(card.values.issuer, "Visa");
  assert.equal(identity.type, "contact"); assert.equal(identity.values.name, "Sam Lee"); assert.deepEqual(identity.extraSecrets, [["Passport number", "PA123"]]);
  assert.equal(ssh.type, "ssh_key"); assert.equal(ssh.values.fingerprint, "SHA256:x");
  assert.match(out.warnings[0], /1 item\(s\) in Bitwarden's trash/);
});

test("Bitwarden organization JSON: collections become folders", async () => {
  const out = await parseBitwarden("org.json", JSON.stringify({ encrypted: false, collections: [{ id: "c1", name: "IT/Network" }, { id: "c2", name: "Other" }],
    items: [{ type: 1, name: "Switch", collectionIds: ["c1", "c2"], login: { username: "a" } }] }));
  assert.deepEqual(out.entries[0].path, ["IT", "Network"]);
  assert.equal(out.multiFolder, 1);
});

// Encrypts an export the way Bitwarden does, to check the importer reads it.
async function protect(plain: object, password: string, kdf: { kdfType: number; kdfIterations: number; kdfMemory?: number; kdfParallelism?: number }) {
  const salt = randomBytes(16).toString("base64");
  const key = await bitwardenKdf(password, salt, { type: kdf.kdfType, iterations: kdf.kdfIterations, memory: kdf.kdfMemory, parallelism: kdf.kdfParallelism });
  const expand = (info: string) => createHmac("sha256", key).update(Buffer.concat([Buffer.from(info), Buffer.from([1])])).digest();
  const enc = expand("enc"), mac = expand("mac");
  const seal = (text: string) => {
    const iv = randomBytes(16), c = createCipheriv("aes-256-cbc", enc, iv);
    const data = Buffer.concat([c.update(text, "utf8"), c.final()]);
    return `2.${iv.toString("base64")}|${data.toString("base64")}|${createHmac("sha256", mac).update(Buffer.concat([iv, data])).digest("base64")}`;
  };
  return JSON.stringify({ encrypted: true, passwordProtected: true, salt, ...kdf, encKeyValidation_DO_NOT_EDIT: seal("check"), data: seal(JSON.stringify(plain)) });
}

test("Bitwarden password-protected JSON: PBKDF2 and Argon2id, right and wrong password", async () => {
  const pbkdf2 = await protect(bwExport, "file pass", { kdfType: 0, kdfIterations: 5000 });
  assert.equal((await parseBitwarden("e.json", pbkdf2, "file pass")).entries.length, 5);
  await assert.rejects(parseBitwarden("e.json", pbkdf2, "wrong"), /not the file password/);
  await assert.rejects(parseBitwarden("e.json", pbkdf2, ""), /protected with a file password/);
  const argon = await protect(bwExport, "file pass", { kdfType: 1, kdfIterations: 3, kdfMemory: 16, kdfParallelism: 1 });
  assert.equal((await parseBitwarden("e.json", argon, "file pass")).entries[0].values.password, "pw1");
});

test("Bitwarden refuses account-restricted exports and unsafe KDF settings", async () => {
  await assert.rejects(parseBitwarden("e.json", JSON.stringify({ encrypted: true, encKeyValidation_DO_NOT_EDIT: "2.a|b|c", items: [] })), /Account restricted/);
  const weak = JSON.stringify({ encrypted: true, passwordProtected: true, salt: "s", kdfType: 0, kdfIterations: 10, encKeyValidation_DO_NOT_EDIT: "2.a|b|c", data: "2.a|b|c" });
  await assert.rejects(parseBitwarden("e.json", weak, "x"), /PBKDF2 settings/);
});

test("Bitwarden CSV: personal and organization exports", async () => {
  const personal = await parseBitwarden("bw.csv",
    'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n' +
    'Network/Core,,login,Core switch,"Line 1\nLine 2","VLAN: 10\nEnable password: s3cret",0,"https://sw.test,https://sw2.test",admin,pw,\n' +
    ',,note,Wi-Fi guest,guestpass,,0,,,,\n');
  assert.equal(personal.entries.length, 2);
  assert.deepEqual(personal.entries[0].path, ["Network", "Core"]);
  assert.equal(personal.entries[0].values.url, "https://sw.test");
  assert.deepEqual(personal.entries[0].extraSecrets, [["Enable password", "s3cret"]]);
  assert.match(personal.entries[0].values.notes, /VLAN:\*\* 10/);
  assert.equal(personal.entries[1].type, "secret");
  const org = await parseBitwarden("org.csv", 'collections,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n"IT,Ops",login,Router,,,0,,root,pw,\n');
  assert.deepEqual(org.entries[0].path, ["IT"]);
  assert.equal(org.multiFolder, 1);
  await assert.rejects(parseBitwarden("x.csv", "a,b\n1,2\n"), /does not look like a Bitwarden CSV/);
});
