// Decides whether an attachment can be shown inside the app, from its bytes rather than the
// type the uploader claimed. HTML, SVG and anything else that could run script are never shown.

export type ViewKind = "image" | "pdf" | "markdown" | "csv" | "text";
export type Viewable = { kind: ViewKind; contentType: string };

export const MAX_TEXT_VIEW = 2 * 1024 * 1024;

const TEXT_EXT = new Set([
  "txt", "log", "conf", "cfg", "ini", "json", "xml", "yaml", "yml", "toml", "ps1", "psm1", "psd1", "sh", "bash", "bat", "cmd",
  "py", "rb", "js", "ts", "sql", "reg", "env", "properties", "pem", "crt", "cer", "pub", "csr", "rdp", "ovpn", "vbs", "tf",
]);

function ext(filename: string) {
  const i = filename.lastIndexOf(".");
  return i < 0 ? "" : filename.slice(i + 1).toLowerCase();
}

function startsWith(data: Uint8Array, bytes: number[], at = 0) {
  return data.length >= at + bytes.length && bytes.every((b, i) => data[at + i] === b);
}

function imageType(data: Uint8Array): string | null {
  if (startsWith(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(data, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(data, [0x47, 0x49, 0x46, 0x38])) return "image/gif";
  if (startsWith(data, [0x52, 0x49, 0x46, 0x46]) && startsWith(data, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  if (startsWith(data, [0x42, 0x4d])) return "image/bmp";
  return null;
}

function isUtf8Text(data: Uint8Array) {
  if (data.length > MAX_TEXT_VIEW) return false;
  if (data.includes(0)) return false;
  try { new TextDecoder("utf-8", { fatal: true }).decode(data); return true; } catch { return false; }
}

export function viewable(filename: string, data: Uint8Array): Viewable | null {
  const img = imageType(data);
  if (img) return { kind: "image", contentType: img };
  if (startsWith(data, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { kind: "pdf", contentType: "application/pdf" };
  const e = ext(filename);
  if (!isUtf8Text(data)) return null;
  if (e === "md" || e === "markdown") return { kind: "markdown", contentType: "text/plain; charset=utf-8" };
  if (e === "csv" || e === "tsv") return { kind: "csv", contentType: "text/plain; charset=utf-8" };
  if (TEXT_EXT.has(e) || e === "") return { kind: "text", contentType: "text/plain; charset=utf-8" };
  return null;
}

// Whether a file name looks viewable, used to show the View button before fetching anything.
export function maybeViewable(filename: string) {
  const e = ext(filename);
  return ["png", "jpg", "jpeg", "gif", "webp", "bmp", "pdf", "md", "markdown", "csv", "tsv"].includes(e) || TEXT_EXT.has(e);
}

// Small CSV/TSV parser for the viewer: quoted fields, doubled quotes, newlines inside quotes.
export function parseDelimited(text: string, sep: string, maxRows = 1000): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = ""; rows.push(row); row = [];
      if (rows.length >= maxRows) return rows;
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
