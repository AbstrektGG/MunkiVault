// Reads a Keeper vault export (JSON from Keeper Commander or the web vault, or Keeper's CSV) and turns each
// record into a MunkiVault entry. Pure functions: nothing here touches the database.

export type ImportEntry = {
  path: string[]; // folder names from the top of the vault
  kind: "credentials" | "items";
  type?: string; // item type when kind is "items"
  values: Record<string, string>;
  extraSecrets: [string, string][]; // fields with no home in the target type that look sensitive
  source: string; // Keeper record type, for the summary
};
export type ParsedImport = { entries: ImportEntry[]; multiFolder: number; warnings: string[] };

type Json = Record<string, unknown>;
const str = (v: unknown): string => (v === null || v === undefined ? "" : typeof v === "object" ? "" : String(v)).trim();
// Keeper uses a backslash between folder names; a doubled backslash is a literal one.
const splitPath = (p: string) => p.replace(/\\\\/g, "\u0000").split("\\").map((s) => s.replace(/\u0000/g, "\\").trim()).filter(Boolean);

const SECRET_TYPES = new Set(["password", "secret", "pinCode", "securityQuestion", "oneTimeCode", "otp", "keyPair", "cardSecurityCode", "accountNumber", "licenseNumber", "note", "pamPassword", "passkey"]);

// A custom field key looks like "$type:label::1", "$type" or a plain label.
function fieldKey(raw: string) {
  const k = raw.replace(/::\d+$/, "");
  if (!k.startsWith("$")) return { type: "text", label: k };
  const [t, ...rest] = k.slice(1).split(":");
  return { type: t, label: rest.join(":") };
}

function flatten(type: string, v: unknown): string {
  if (v === null || v === undefined) return "";
  if (Array.isArray(v)) return v.map((x) => flatten(type, x)).filter(Boolean).join(", ");
  if (typeof v !== "object") return String(v).trim();
  const o = v as Json;
  if (type === "name") return [o.first, o.middle, o.last].map(str).filter(Boolean).join(" ");
  if (type === "phone") return [o.region ? `+${str(o.region).replace(/^\+/, "")}` : "", str(o.number), o.ext ? `ext ${str(o.ext)}` : ""].filter(Boolean).join(" ");
  if (type === "address") return [o.street1, o.street2, o.city, o.state, o.zip, o.country].map(str).filter(Boolean).join(", ");
  if (type === "host") return [str(o.hostName), str(o.port)].filter(Boolean).join(":");
  if (type === "securityQuestion") return [str(o.question), str(o.answer)].filter(Boolean).join(" ");
  return Object.entries(o).map(([k, x]) => `${k}: ${flatten(k, x)}`).filter((l) => !l.endsWith(": ")).join("\n");
}

// Keeper card expiry "MM/YYYY" becomes the last day of that month.
function cardExpiry(v: string): string {
  const m = v.match(/^(\d{1,2})\s*\/\s*(\d{2,4})$/);
  if (!m) return "";
  const year = Number(m[2].length === 2 ? `20${m[2]}` : m[2]), month = Number(m[1]);
  if (month < 1 || month > 12) return "";
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}
const isoDate = (v: unknown): string => {
  if (typeof v === "number") return new Date(v).toISOString().slice(0, 10);
  const s = str(v);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : "";
};

type Field = { type: string; label: string; value: unknown };

function fieldsOf(r: Json): Field[] {
  const out: Field[] = [];
  const cf = r.custom_fields ?? r.customFields ?? r.custom;
  if (cf && typeof cf === "object" && !Array.isArray(cf)) {
    for (const [k, v] of Object.entries(cf as Json)) out.push({ ...fieldKey(k), value: v });
  } else if (Array.isArray(cf)) {
    for (const f of cf as Json[]) out.push({ type: str(f.type) || "text", label: str(f.label ?? f.name), value: f.value });
  }
  // Newer exports can also carry typed fields in "fields".
  if (Array.isArray(r.fields)) for (const f of r.fields as Json[]) out.push({ type: str(f.type) || "text", label: str(f.label), value: Array.isArray(f.value) && f.value.length === 1 ? f.value[0] : f.value });
  return out;
}

function recordToEntry(r: Json, path: string[]): ImportEntry {
  const source = str(r.$type ?? r.type) || "login";
  const fields = fieldsOf(r);
  const used = new Set<Field>();
  const take = (...types: string[]) => {
    const f = fields.find((x) => !used.has(x) && types.includes(x.type));
    if (!f) return "";
    used.add(f);
    return flatten(f.type, f.value);
  };
  const takeObj = (type: string) => { const f = fields.find((x) => !used.has(x) && x.type === type); if (f) used.add(f); return (f?.value ?? null) as Json | null; };
  const title = str(r.title) || "Untitled";
  const login = str(r.login) || take("login");
  const password = str(r.password) || take("password");
  const url = str(r.login_url ?? r.url) || take("url");
  let notes = str(r.notes);
  let entry: ImportEntry;
  const base = { path, extraSecrets: [] as [string, string][], source };

  switch (source) {
    case "sshKeys": {
      const kp = takeObj("keyPair") ?? {};
      entry = { ...base, kind: "items", type: "ssh_key", values: { name: title, username: login, privateKey: str(kp.privateKey), publicKey: str(kp.publicKey), passphrase: password } };
      break;
    }
    case "bankCard": {
      const card = takeObj("paymentCard") ?? {};
      entry = { ...base, kind: "items", type: "credit_card", values: { name: title, cardholder: take("text", "name"), cardNumber: str(card.cardNumber), cvv: str(card.cardSecurityCode), expiresAt: cardExpiry(str(card.cardExpirationDate)), pin: take("pinCode") } };
      break;
    }
    case "bankAccount": {
      const acct = takeObj("bankAccount") ?? {};
      entry = { ...base, kind: "items", type: "bank", values: { name: title, accountName: take("name"), branch: str(acct.routingNumber), accountNumber: str(acct.accountNumber), pin: take("pinCode") } };
      if (str(acct.accountType)) notes = [`Account type: ${str(acct.accountType)}`, notes].filter(Boolean).join("\n\n");
      if (login || password) { entry.extraSecrets.push(["Online banking login", login]); if (password) entry.extraSecrets.push(["Online banking password", password]); }
      break;
    }
    case "encryptedNotes":
      entry = { ...base, kind: "items", type: "secret", values: { name: title, secret: take("note") || notes } };
      if (!entry.values.secret || entry.values.secret === notes) notes = "";
      break;
    case "softwareLicense":
      entry = { ...base, kind: "items", type: "software_license", values: { name: title, product: title, licenseKey: take("licenseNumber"), purchaseDate: isoDate(takeObj("date")), expiresAt: isoDate(takeObj("expirationDate")) } };
      break;
    case "wifiCredentials":
      entry = { ...base, kind: "items", type: "wifi", values: { name: title, ssid: take("text") || title, wifiPassword: password } };
      break;
    case "contact":
      entry = { ...base, kind: "items", type: "contact", values: { name: take("name") || title, company: take("text"), email: take("email"), phone: take("phone"), address: take("address") } };
      break;
    case "address":
      entry = { ...base, kind: "items", type: "contact", values: { name: title, address: take("address"), phone: take("phone"), email: take("email") } };
      break;
    case "databaseCredentials": case "serverCredentials": {
      const host = take("host");
      entry = { ...base, kind: "credentials", values: { name: title, username: login, password, url: url || host } };
      const dbType = take("text");
      if (host && url) notes = [`Host: ${host}`, notes].filter(Boolean).join("\n\n");
      if (dbType) notes = [`Database type: ${dbType}`, notes].filter(Boolean).join("\n\n");
      break;
    }
    default:
      entry = { ...base, kind: "credentials", values: { name: title, username: login, password, url } };
  }

  // A one-time code goes on credentials; other types keep it as an extra secret.
  const otp = take("oneTimeCode", "otp") || (fields.find((f) => !used.has(f) && /^otpauth:\/\//i.test(str(f.value)))?.value as string | undefined) || "";
  if (otp) {
    used.add(fields.find((f) => str(f.value) === otp) ?? ({} as Field));
    if (entry.kind === "credentials") entry.values.totp = otp; else entry.extraSecrets.push(["One-time code", otp]);
  }

  // Anything left: sensitive values go to a separate secret entry, the rest into the notes.
  const lines: string[] = [];
  for (const f of fields) {
    if (used.has(f)) continue;
    const value = flatten(f.type, f.value);
    if (!value) continue;
    const label = f.label || f.type.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
    if (SECRET_TYPES.has(f.type) || /pass|secret|pin|key|token/i.test(label)) entry.extraSecrets.push([label, value]);
    else lines.push(`**${label}:** ${value}`);
  }
  if (lines.length) notes = [notes, lines.join("  \n")].filter(Boolean).join("\n\n");
  if (notes) entry.values.notes = notes;
  return entry;
}

function folderPathOf(r: Json): { path: string[]; count: number } {
  const list = Array.isArray(r.folders) ? (r.folders as Json[]) : [];
  if (!list.length) return { path: [], count: 0 };
  const f = list[0];
  return { path: [...splitPath(str(f.shared_folder)), ...splitPath(str(f.folder))], count: list.length };
}

export function parseKeeperJson(text: string): ParsedImport {
  let doc: unknown;
  try { doc = JSON.parse(text.replace(/^﻿/, "")); } catch { throw new Error("The file is not valid JSON."); }
  const records = Array.isArray(doc) ? doc : (doc as Json)?.records;
  if (!Array.isArray(records)) throw new Error("No records found. Export from Keeper as JSON (Settings, Export) and upload that file.");
  const out: ParsedImport = { entries: [], multiFolder: 0, warnings: [] };
  for (const r of records as Json[]) {
    if (!r || typeof r !== "object") continue;
    const { path, count } = folderPathOf(r);
    if (count > 1) out.multiFolder++;
    out.entries.push(recordToEntry(r, path));
  }
  return out;
}

// CSV with quoted fields, as Keeper writes it.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && s[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

// Keeper CSV: Folder, Title, Login, Password, Website Address, Notes, Shared Folder, then custom field name/value pairs.
export function parseKeeperCsv(text: string): ParsedImport {
  const rows = parseCsv(text);
  if (rows.length && /^folder$/i.test(rows[0][0]?.trim()) && /title/i.test(rows[0][1] ?? "")) rows.shift();
  const out: ParsedImport = { entries: [], multiFolder: 0, warnings: [] };
  for (const c of rows) {
    if (c.length < 4) { out.warnings.push(`Skipped a line with only ${c.length} column(s).`); continue; }
    const custom: Json = {};
    for (let i = 7; i + 1 < c.length; i += 2) if (c[i]) custom[c[i] === "TFC:Keeper" ? "$oneTimeCode" : c[i]] = c[i + 1];
    const path = [...splitPath(c[6] ?? ""), ...splitPath(c[0] ?? "")];
    out.entries.push(recordToEntry({ title: c[1], login: c[2], password: c[3], login_url: c[4], notes: c[5], custom_fields: custom }, path));
  }
  return out;
}

export function parseKeeper(filename: string, text: string): ParsedImport {
  const t = text.trimStart();
  return /\.json$/i.test(filename) || t.startsWith("{") || t.startsWith("[") ? parseKeeperJson(text) : parseKeeperCsv(text);
}
