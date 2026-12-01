import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/lib/auth";
import { audit, has, isUuid, permsFor } from "@/lib/access";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { eq } from "drizzle-orm";
import { sameOrigin } from "@/lib/request";
import { parseKeeper } from "@/lib/keeper";
import { importEntries, summarise } from "@/lib/importer";
import { DEMO_REFUSAL, isDemo } from "@/lib/demo";

const MAX = 25 * 1024 * 1024;

// POST a Keeper export with mode=preview to see what would be imported, or mode=import to import it.
export async function POST(req: NextRequest) {
  // Nobody may upload files to the shared demo (lib/demo.ts).
  if (isDemo()) return NextResponse.json({ error: DEMO_REFUSAL }, { status: 403 });
  if (!sameOrigin(req)) return NextResponse.json({ error: "Cross-site request refused." }, { status: 403 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX + 100_000) return NextResponse.json({ error: "The file is larger than 25 MB." }, { status: 413 });
  const form = await req.formData();
  const file = form.get("file");
  const orgId = String(form.get("orgId") ?? "");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose the Keeper export file." }, { status: 400 });
  if (file.size > MAX) return NextResponse.json({ error: "The file is larger than 25 MB." }, { status: 413 });
  const [org] = isUuid(orgId) ? await db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1) : [];
  if (!org || !has(await permsFor(user, org), "edit")) return NextResponse.json({ error: "You cannot add entries to that vault." }, { status: 403 });

  let parsed;
  try { parsed = parseKeeper(file.name, await file.text()); } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "The file could not be read." }, { status: 400 }); }
  if (!parsed.entries.length) return NextResponse.json({ error: "The file has no records to import." }, { status: 400 });
  const root = String(form.get("root") ?? "").trim().slice(0, 100);
  if (form.get("mode") !== "import") return NextResponse.json({ summary: summarise(parsed, root) });

  const summary = await importEntries(org.id, parsed, { root, skipDuplicates: form.get("skipDuplicates") === "on" }, user.id);
  await audit(user, "import.keeper", { orgId: org.id, entityType: "organizations", entityId: org.id,
    detail: `${summary.imported} imported, ${summary.skipped} skipped, ${summary.failed.length} failed from ${file.name}` });
  return NextResponse.json({ summary });
}
