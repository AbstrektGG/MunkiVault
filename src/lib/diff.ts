// Minimal line diff (longest common subsequence) for version history.
export type DiffLine = { op: "same" | "add" | "del"; text: string };

export function diffLines(before: string, after: string): DiffLine[] {
  const a = before === "" ? [] : before.split("\n");
  const b = after === "" ? [] : after.split("\n");
  // Very large inputs fall back to a whole-block replacement to keep the table small.
  if (a.length * b.length > 4_000_000) {
    return [...a.map((text) => ({ op: "del" as const, text })), ...b.map((text) => ({ op: "add" as const, text }))];
  }
  const lcs: Uint32Array[] = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { out.push({ op: "same", text: a[i] }); i++; j++; }
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) out.push({ op: "del", text: a[i++] });
    else out.push({ op: "add", text: b[j++] });
  }
  while (i < a.length) out.push({ op: "del", text: a[i++] });
  while (j < b.length) out.push({ op: "add", text: b[j++] });
  return out;
}

// Keeps two lines of context around each change and folds the rest.
export function fold(lines: DiffLine[]): (DiffLine | { op: "gap"; text: string })[] {
  const keep = lines.map((l, i) => l.op !== "same" || lines.slice(Math.max(0, i - 2), i + 3).some((n) => n.op !== "same"));
  const out: (DiffLine | { op: "gap"; text: string })[] = [];
  let skipped = 0;
  lines.forEach((l, i) => {
    if (keep[i]) { if (skipped) out.push({ op: "gap", text: `${skipped} unchanged line${skipped === 1 ? "" : "s"}` }); skipped = 0; out.push(l); }
    else skipped++;
  });
  if (skipped) out.push({ op: "gap", text: `${skipped} unchanged line${skipped === 1 ? "" : "s"}` });
  return out;
}
