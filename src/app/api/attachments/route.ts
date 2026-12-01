import { NextResponse, type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { db } from "@/db";
import { attachments } from "@/db/schema";
import { audit, isUuid, requireOrg } from "@/lib/access";
import { isKind } from "@/lib/entities";
import { getEntry } from "@/lib/store";
import { MAX_ATTACHMENT_BYTES, removeStoredFile, storeFile } from "@/lib/extras";
import { sameOrigin } from "@/lib/request";
import { DEMO_REFUSAL, isDemo } from "@/lib/demo";

export const dynamic = "force-dynamic";

// Upload one file to an entry. Needs "Create and edit" on the entry's organization.
export async function POST(req: NextRequest) {
  // Nobody may upload files to the shared demo (lib/demo.ts).
  if (isDemo()) return NextResponse.json({ error: DEMO_REFUSAL }, { status: 403 });
  if (!sameOrigin(req)) return NextResponse.json({ error: "Cross-site request refused." }, { status: 403 });
  const form = await req.formData();
  const orgId = String(form.get("orgId") ?? ""), kind = String(form.get("kind") ?? ""), entityId = String(form.get("entityId") ?? "");
  const file = form.get("file");
  if (!isUuid(orgId) || !isKind(kind) || !isUuid(entityId) || !(file instanceof File)) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  let user;
  try { ({ user } = await requireOrg(orgId, "edit")); } catch { return NextResponse.json({ error: "You do not have permission to add files here." }, { status: 403 }); }
  const entry = await getEntry(kind, orgId, entityId);
  if (!entry) return NextResponse.json({ error: "This entry no longer exists." }, { status: 404 });
  if (file.size > MAX_ATTACHMENT_BYTES) return NextResponse.json({ error: `Files can be up to ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB.` }, { status: 413 });
  if (!file.size) return NextResponse.json({ error: "The file is empty." }, { status: 400 });
  const id = randomUUID();
  const filename = (file.name || "file").replace(/[\\/\0\r\n]/g, "_").slice(0, 200);
  const sensitive = form.get("sensitive") !== "false";
  try {
    const sha256 = await storeFile(id, Buffer.from(await file.arrayBuffer()));
    await db.insert(attachments).values({ id, orgId, kind, entityId, filename, contentType: (file.type || "application/octet-stream").slice(0, 100), size: file.size, sha256, sensitive, uploadedBy: user.id });
  } catch (err) {
    await removeStoredFile(id);
    console.error("Attachment upload failed", err);
    return NextResponse.json({ error: "The file could not be stored." }, { status: 500 });
  }
  await audit(user, "attachment.uploaded", { orgId, entityType: kind, entityId, detail: `${entry.name}: ${filename}${sensitive ? " (contains secrets)" : ""}` });
  return NextResponse.json({ id });
}
