import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { attachments } from "@/db/schema";
import { audit, isUuid, requireOrg } from "@/lib/access";
import { readStoredFile, removeStoredFile } from "@/lib/extras";
import { sameOrigin } from "@/lib/request";
import { viewable } from "@/lib/viewer";

export const dynamic = "force-dynamic";

async function load(attachmentId: string) {
  if (!isUuid(attachmentId)) return null;
  const [a] = await db.select().from(attachments).where(eq(attachments.id, attachmentId)).limit(1);
  return a ?? null;
}

// Download. Files marked as containing secrets need "Use secrets"; others need "View entries".
// Downloads are always sent as attachments. With ?view=1 the file is shown in the app instead,
// but only when its bytes are an image, a PDF or plain UTF-8 text; the type is taken from the
// content, never from the uploader, so an HTML or SVG file can never be displayed or run.
export async function GET(req: NextRequest, { params }: { params: Promise<{ attachmentId: string }> }) {
  const a = await load((await params).attachmentId);
  if (!a) return new NextResponse("Not found", { status: 404 });
  const view = req.nextUrl.searchParams.get("view") === "1";
  let user;
  try { ({ user } = await requireOrg(a.orgId, a.sensitive ? "reveal" : "view")); } catch { return new NextResponse(`You do not have permission to ${view ? "view" : "download"} this file.`, { status: 403 }); }
  let data: Buffer;
  try { data = await readStoredFile(a.id); } catch { return new NextResponse("The file is missing or damaged.", { status: 410 }); }
  const safeName = a.filename.replace(/[^\x20-\x7e]|"/g, "_");
  if (view) {
    const v = viewable(a.filename, data);
    if (!v) return new NextResponse("This type of file cannot be shown here. Download it instead.", { status: 415 });
    await audit(user, "attachment.viewed", { orgId: a.orgId, entityType: a.kind, entityId: a.entityId, detail: a.filename });
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": v.contentType,
        "Content-Disposition": `inline; filename="${safeName}"`,
        "Content-Length": String(data.length),
        "X-Content-Type-Options": "nosniff",
        "X-View-Kind": v.kind,
        "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      },
    });
  }
  await audit(user, "attachment.downloaded", { orgId: a.orgId, entityType: a.kind, entityId: a.entityId, detail: a.filename });
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(a.filename)}`,
      "Content-Length": String(data.length),
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ attachmentId: string }> }) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Cross-site request refused." }, { status: 403 });
  const a = await load((await params).attachmentId);
  if (!a) return NextResponse.json({ error: "Not found." }, { status: 404 });
  let user;
  try { ({ user } = await requireOrg(a.orgId, "delete")); } catch { return NextResponse.json({ error: "You do not have permission to delete files here." }, { status: 403 }); }
  await db.delete(attachments).where(eq(attachments.id, a.id));
  await removeStoredFile(a.id);
  await audit(user, "attachment.deleted", { orgId: a.orgId, entityType: a.kind, entityId: a.entityId, detail: a.filename });
  return NextResponse.json({ ok: true });
}

// Mark a file as containing secrets, or clear the mark. Needs "Create and edit". Clearing it also
// needs "Use secrets", since it opens the file to everyone who can view the entry.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ attachmentId: string }> }) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Cross-site request refused." }, { status: 403 });
  const a = await load((await params).attachmentId);
  if (!a) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { sensitive?: unknown } | null;
  if (typeof body?.sensitive !== "boolean") return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const sensitive = body.sensitive;
  let user;
  try {
    ({ user } = await requireOrg(a.orgId, "edit"));
    if (!sensitive) await requireOrg(a.orgId, "reveal");
  } catch (err) {
    const msg = err instanceof Error && !("digest" in err) && err.message ? err.message : "You do not have permission to change this file.";
    return NextResponse.json({ error: msg }, { status: 403 });
  }
  if (a.sensitive !== sensitive) {
    await db.update(attachments).set({ sensitive }).where(eq(attachments.id, a.id));
    await audit(user, "attachment.sensitivity_changed", { orgId: a.orgId, entityType: a.kind, entityId: a.entityId, detail: `${a.filename}: ${sensitive ? "marked as containing secrets" : "no longer marked as containing secrets"}` });
  }
  return NextResponse.json({ ok: true, sensitive });
}
