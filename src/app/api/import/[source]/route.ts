import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/lib/auth";
import { audit, has, isUuid, permsFor } from "@/lib/access";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { eq } from "drizzle-orm";
import { sameOrigin } from "@/lib/request";
import { parseKeeper } from "@/lib/keeper";
import { parseBitwarden } from "@/lib/bitwarden";
import { importEntries, summarise } from "@/lib/importer";
import type { ParsedImport } from "@/lib/import-format";

const MAX = 25 * 1024 * 1024;

// The apps MunkiVault imports from: /api/import/keeper and /api/import/bitwarden (Bitwarden and Vaultwarden).
const SOURCES: Record<string, { app: string; parse: (name: string, text: string, password: string) => ParsedImport | Promise<ParsedImport> }> = {
  keeper: { app: "Keeper", parse: (name, text) => parseKeeper(name, text) },
  bitwarden: { app: "Bitwarden", parse: (name, text, password) => parseBitwarden(name, text, password) },
};

// POST an export with mode=preview to see what would be imported, or mode=import to import it.
export async function POST(req: NextRequest, { params }: { params: Promise<{ source: string }> }) {
  const source = SOURCES[(await params).source];
  if (!source) return NextResponse.json({ error: "Unknown import source." }, { status: 404 });
  if (!sameOrigin(req)) return NextResponse.json({ error: "Cross-site request refused." }, { status: 403 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX + 100_000) return NextResponse.json({ error: "The file is larger than 25 MB." }, { status: 413 });
  const form = await req.formData();
  const file = form.get("file");
  const orgId = String(form.get("orgId") ?? "");
  if (!(file instanceof File)) return NextResponse.json({ error: `Choose the ${source.app} export file.` }, { status: 400 });
  if (file.size > MAX) return NextResponse.json({ error: "The file is larger than 25 MB." }, { status: 413 });
  const [org] = isUuid(orgId) ? await db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1) : [];
  if (!org || !has(await permsFor(user, org), "edit")) return NextResponse.json({ error: "You cannot add entries to that vault." }, { status: 403 });

  let parsed: ParsedImport;
  try { parsed = await source.parse(file.name, await file.text(), String(form.get("filePassword") ?? "")); }
  catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "The file could not be read." }, { status: 400 }); }
  if (!parsed.entries.length) return NextResponse.json({ error: "The file has no records to import." }, { status: 400 });
  const root = String(form.get("root") ?? "").trim().slice(0, 100);
  if (form.get("mode") !== "import") return NextResponse.json({ summary: summarise(parsed, root) });

  const summary = await importEntries(org.id, parsed, { root, skipDuplicates: form.get("skipDuplicates") === "on", app: source.app }, user.id);
  await audit(user, `import.${(await params).source}`, { orgId: org.id, entityType: "organizations", entityId: org.id,
    detail: `${summary.imported} imported, ${summary.skipped} skipped, ${summary.failed.length} failed from ${file.name}` });
  return NextResponse.json({ summary });
}
