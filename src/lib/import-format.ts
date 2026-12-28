// What every importer (Keeper, Bitwarden) turns an export into, before lib/importer.ts writes it to a
// vault. Pure: nothing here touches the database.

export type ImportEntry = {
  path: string[]; // folder names from the top of the vault
  kind: "credentials" | "items";
  type?: string; // item type when kind is "items"
  values: Record<string, string>;
  extraSecrets: [string, string][]; // fields with no home in the target type that look sensitive
  source: string; // the other app's record type, for the summary
};
export type ParsedImport = { entries: ImportEntry[]; multiFolder: number; warnings: string[] };

// CSV with quoted fields, as Keeper and Bitwarden write it.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const s = text.replace(/^\uFEFF/, "");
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

// A card's expiry month and year become the last day of that month, as YYYY-MM-DD.
export function cardExpiry(month: string, year: string): string {
  const m = Number(month), y = Number(year.length === 2 ? `20${year}` : year);
  if (!Number.isInteger(m) || m < 1 || m > 12 || !Number.isInteger(y) || y < 1900) return "";
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
