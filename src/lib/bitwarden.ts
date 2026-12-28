// Reads a Bitwarden or Vaultwarden vault export and turns each item into a MunkiVault entry:
//
//   - JSON, as is (File, Export vault, ".json");
//   - JSON protected with a file password (".json (Encrypted)", "Password protected"), decrypted here
//     with the password the person typed: PBKDF2-SHA256 or Argon2id, then AES-256-CBC with HMAC-SHA256,
//     exactly as Bitwarden's own importer does (its SDK: bitwarden-crypto keys/kdf.rs);
//   - CSV, from a personal vault (folder column) or an organization (collections column).
//
// An "Account restricted" encrypted export can only be opened by the same Bitwarden account, so it is
// refused with a note to export again. Vaultwarden writes the same formats. Pure functions apart from
// the key derivation: nothing here touches the database.

import { createDecipheriv, createHash, createHmac, pbkdf2Sync, timingSafeEqual } from "node:crypto";
import { argon2id } from "hash-wasm";
import { cardExpiry, parseCsv, type ImportEntry, type ParsedImport } from "./import-format";

type Json = Record<string, unknown>;
const str = (v: unknown): string => (v === null || v === undefined || typeof v === "object" ? "" : String(v)).trim();

// Bitwarden's item types.
const TYPE_NAMES: Record<number, string> = { 1: "Login", 2: "Secure note", 3: "Card", 4: "Identity", 5: "SSH key" };
// Custom field types: 0 text, 1 hidden, 2 boolean, 3 linked (points at another field; nothing to keep).
const HIDDEN = 1, BOOLEAN = 2, LINKED = 3;

// Folder and collection names nest with "/", as Bitwarden shows them.
const splitPath = (p: string) => p.split("/").map((s) => s.trim()).filter(Boolean);

function itemToEntry(it: Json, path: string[]): ImportEntry {
  const type = Number(it.type);
  const source = TYPE_NAMES[type] ?? "Item";
  const title = str(it.name) || "Untitled";
  let notes = str(it.notes);
  const base = { path, extraSecrets: [] as [string, string][], source };
  const lines: string[] = [];
  let entry: ImportEntry;

  switch (type) {
    case 3: {
      const c = (it.card ?? {}) as Json;
      entry = { ...base, kind: "items", type: "credit_card", values: {
        name: title, cardholder: str(c.cardholderName), cardNumber: str(c.number), cvv: str(c.code),
        expiresAt: cardExpiry(str(c.expMonth), str(c.expYear)), issuer: str(c.brand) } };
      break;
    }
    case 4: {
      const id = (it.identity ?? {}) as Json;
      const person = [id.title, id.firstName, id.middleName, id.lastName].map(str).filter(Boolean).join(" ");
      const address = [id.address1, id.address2, id.address3, id.city, id.state, id.postalCode, id.country].map(str).filter(Boolean).join(", ");
      entry = { ...base, kind: "items", type: "contact", values: {
        name: person || title, company: str(id.company), email: str(id.email), phone: str(id.phone), address } };
      if (person && person !== title) lines.push(`**Saved as:** ${title}`);
      if (str(id.username)) lines.push(`**Username:** ${str(id.username)}`);
      for (const [k, label] of [["ssn", "Social security number"], ["passportNumber", "Passport number"], ["licenseNumber", "Licence number"]] as const) {
        if (str(id[k])) entry.extraSecrets.push([label, str(id[k])]);
      }
      break;
    }
    case 5: {
      const k = (it.sshKey ?? {}) as Json;
      entry = { ...base, kind: "items", type: "ssh_key", values: {
        name: title, privateKey: str(k.privateKey), publicKey: str(k.publicKey), fingerprint: str(k.keyFingerprint) } };
      break;
    }
    case 2:
      // A secure note is usually the secret itself, so it goes in the encrypted field, not the notes.
      entry = { ...base, kind: "items", type: "secret", values: { name: title, secret: notes } };
      notes = "";
      break;
    default: {
      const l = (it.login ?? {}) as Json;
      const uris = (Array.isArray(l.uris) ? (l.uris as Json[]) : []).map((u) => str(u?.uri)).filter(Boolean);
      entry = { ...base, kind: "credentials", values: {
        name: title, username: str(l.username), password: str(l.password), url: uris[0] ?? "", totp: str(l.totp) } };
      uris.slice(1).forEach((u, i) => lines.push(`**Website ${i + 2}:** ${u}`));
      if (Array.isArray(l.fido2Credentials) && l.fido2Credentials.length) lines.push("_This login had a passkey in Bitwarden. Passkeys are not exported; add it again where you use it._");
    }
  }

  // Custom fields: hidden ones, and anything that looks secret, go to the extra encrypted entry.
  for (const f of Array.isArray(it.fields) ? (it.fields as Json[]) : []) {
    const ftype = Number(f.type);
    if (ftype === LINKED) continue;
    const label = str(f.name) || "Field";
    const value = ftype === BOOLEAN ? (str(f.value) === "true" ? "Yes" : "No") : str(f.value);
    if (!value) continue;
    if (ftype === HIDDEN || /pass|secret|pin|key|token/i.test(label)) entry.extraSecrets.push([label, value]);
    else lines.push(`**${label}:** ${value}`);
  }
  if (lines.length) notes = [notes, lines.join("  \n")].filter(Boolean).join("\n\n");
  if (notes) entry.values.notes = notes;
  return entry;
}

function parsePlainJson(doc: Json): ParsedImport {
  const items = doc.items;
  if (!Array.isArray(items)) throw new Error("No items found. Export from Bitwarden as .json and upload that file.");
  const folderNames = new Map<string, string>();
  for (const f of [...(Array.isArray(doc.folders) ? doc.folders : []), ...(Array.isArray(doc.collections) ? doc.collections : [])] as Json[]) {
    if (f && str(f.id)) folderNames.set(str(f.id), str(f.name));
  }
  const out: ParsedImport = { entries: [], multiFolder: 0, warnings: [] };
  let deleted = 0;
  for (const it of items as Json[]) {
    if (!it || typeof it !== "object") continue;
    if (it.deletedDate) { deleted++; continue; }
    const collections = Array.isArray(it.collectionIds) ? (it.collectionIds as string[]) : [];
    if (collections.length > 1) out.multiFolder++;
    const where = str(it.folderId) || collections[0] || "";
    out.entries.push(itemToEntry(it, splitPath(folderNames.get(where) ?? "")));
  }
  if (deleted) out.warnings.push(`${deleted} item(s) in Bitwarden's trash were left out.`);
  return out;
}

// ---- Password-protected exports ----

/** HKDF-Expand (no extract step) for one 32-byte block, as Bitwarden stretches a derived key. */
const hkdfExpand32 = (key: Buffer, info: string) => createHmac("sha256", key).update(Buffer.concat([Buffer.from(info), Buffer.from([1])])).digest();

/** The 32-byte key a password and salt give under a Bitwarden KDF (before stretching). */
export async function bitwardenKdf(password: string, salt: string, kdf: { type: number; iterations: number; memory?: number; parallelism?: number }): Promise<Buffer> {
  if (kdf.type === 0) {
    if (!(kdf.iterations >= 5000 && kdf.iterations <= 2_000_000)) throw new Error("This export uses PBKDF2 settings MunkiVault does not accept.");
    return pbkdf2Sync(Buffer.from(password, "utf8"), Buffer.from(salt, "utf8"), kdf.iterations, 32, "sha256");
  }
  if (kdf.type === 1) {
    const { iterations, memory = 0, parallelism = 0 } = kdf;
    if (!(iterations >= 2 && iterations <= 10 && memory >= 16 && memory <= 1024 && parallelism >= 1 && parallelism <= 16)) {
      throw new Error("This export uses Argon2id settings MunkiVault does not accept.");
    }
    const out = await argon2id({
      password: Buffer.from(password, "utf8"), salt: createHash("sha256").update(Buffer.from(salt, "utf8")).digest(),
      iterations, memorySize: memory * 1024, parallelism, hashLength: 32, outputType: "binary",
    });
    return Buffer.from(out);
  }
  throw new Error("This export uses a key derivation MunkiVault does not know.");
}

/** Decrypts a type 2 EncString ("2.iv|data|mac", base64) with a stretched key; null when the key is wrong. */
export function decryptEncString(enc: string, encKey: Buffer, macKey: Buffer): string | null {
  const m = /^2\.([A-Za-z0-9+/=]+)\|([A-Za-z0-9+/=]+)\|([A-Za-z0-9+/=]+)$/.exec(enc.trim());
  if (!m) throw new Error("The export's encrypted data is not in a form MunkiVault can read.");
  const [iv, data, mac] = m.slice(1).map((p) => Buffer.from(p, "base64"));
  const expected = createHmac("sha256", macKey).update(Buffer.concat([iv, data])).digest();
  if (mac.length !== expected.length || !timingSafeEqual(mac, expected)) return null;
  const d = createDecipheriv("aes-256-cbc", encKey, iv);
  return Buffer.concat([d.update(data), d.final()]).toString("utf8");
}

async function decryptExport(doc: Json, password: string): Promise<Json> {
  if (!password) throw new Error("This Bitwarden export is protected with a file password. Enter it to import.");
  const salt = str(doc.salt), check = str(doc.encKeyValidation_DO_NOT_EDIT), data = str(doc.data);
  if (!salt || !check || !data) throw new Error("This encrypted export is incomplete.");
  const key = await bitwardenKdf(password, salt, {
    type: Number(doc.kdfType), iterations: Number(doc.kdfIterations), memory: Number(doc.kdfMemory ?? 0), parallelism: Number(doc.kdfParallelism ?? 0),
  });
  const encKey = hkdfExpand32(key, "enc"), macKey = hkdfExpand32(key, "mac");
  if (decryptEncString(check, encKey, macKey) === null) throw new Error("That is not the file password for this export.");
  const plain = decryptEncString(data, encKey, macKey);
  if (plain === null) throw new Error("The export's contents do not match its password check. The file may be damaged.");
  try { return JSON.parse(plain) as Json; } catch { throw new Error("The decrypted export is not valid JSON."); }
}

export async function parseBitwardenJson(text: string, password = ""): Promise<ParsedImport> {
  let doc: Json;
  try { doc = JSON.parse(text.replace(/^\uFEFF/, "")) as Json; } catch { throw new Error("The file is not valid JSON."); }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw new Error("No items found. Export from Bitwarden as .json and upload that file.");
  if (doc.encrypted === true) {
    if (doc.passwordProtected !== true) {
      throw new Error("This is an \"Account restricted\" encrypted export, which only the same Bitwarden account can open. Export again as .json, or as .json (Encrypted) with \"Password protected\" and a file password.");
    }
    doc = await decryptExport(doc, password);
  }
  return parsePlainJson(doc);
}

// Bitwarden CSV: folder (or collections), favorite, type, name, notes, fields, reprompt, login_uri,
// login_username, login_password, login_totp. Only logins and notes come out in CSV.
export function parseBitwardenCsv(text: string): ParsedImport {
  const rows = parseCsv(text);
  const head = (rows.shift() ?? []).map((h) => h.trim().toLowerCase());
  const col = (name: string) => head.indexOf(name);
  if (col("name") < 0 || col("type") < 0) throw new Error("This does not look like a Bitwarden CSV export (no name and type columns).");
  const pathCol = col("folder") >= 0 ? col("folder") : col("collections");
  const out: ParsedImport = { entries: [], multiFolder: 0, warnings: [] };
  for (const c of rows) {
    const get = (name: string) => (col(name) >= 0 ? c[col(name)] ?? "" : "");
    const places = pathCol >= 0 ? (c[pathCol] ?? "").split(",").map((s) => s.trim()).filter(Boolean) : [];
    if (places.length > 1) out.multiFolder++;
    // "name: value" per line; the CSV does not say which were hidden, so the label decides.
    const fields = get("fields").split(/\r?\n/).map((l) => l.match(/^([^:]+):\s?(.*)$/)).filter(Boolean)
      .map((m) => ({ name: m![1].trim(), value: m![2], type: 0 }));
    const isNote = get("type").trim().toLowerCase() === "note";
    const item: Json = {
      type: isNote ? 2 : 1, name: get("name"), notes: get("notes"), fields,
      login: { username: get("login_username"), password: get("login_password"), totp: get("login_totp"),
        uris: get("login_uri").split(",").map((u) => ({ uri: u.trim() })) },
    };
    out.entries.push(itemToEntry(item, splitPath(places[0] ?? "")));
  }
  return out;
}

export async function parseBitwarden(filename: string, text: string, password = ""): Promise<ParsedImport> {
  const t = text.trimStart();
  return /\.json$/i.test(filename) || t.startsWith("{") ? parseBitwardenJson(text, password) : parseBitwardenCsv(text);
}
