import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db";
import { iconImages } from "@/db/schema";
import { currentUser } from "@/lib/auth";
import { audit } from "@/lib/access";
import { sameOrigin } from "@/lib/request";
import { DEMO_REFUSAL, isDemo } from "@/lib/demo";

export const dynamic = "force-dynamic";
const MAX = 100 * 1024;

// The file's real type, from its first bytes. SVG is not accepted: it can carry scripts.
function sniff(b: Buffer): string | null {
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 6 && (b.subarray(0, 6).toString("latin1") === "GIF87a" || b.subarray(0, 6).toString("latin1") === "GIF89a")) return "image/gif";
  if (b.length > 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

export async function POST(req: NextRequest) {
  // Nobody may upload files to the shared demo (lib/demo.ts).
  if (isDemo()) return NextResponse.json({ error: DEMO_REFUSAL }, { status: 403 });
  if (!sameOrigin(req)) return NextResponse.json({ error: "Cross-site request refused." }, { status: 403 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose an image." }, { status: 400 });
  if (file.size > MAX) return NextResponse.json({ error: "Icons can be up to 100 KB. A 64 x 64 PNG is plenty." }, { status: 413 });
  const data = Buffer.from(await file.arrayBuffer());
  const type = sniff(data);
  if (!type) return NextResponse.json({ error: "Use a PNG, JPEG, WebP or GIF image." }, { status: 415 });
  const name = (String(form.get("name") ?? "") || file.name || "Icon").replace(/\.[a-z0-9]+$/i, "").slice(0, 80);
  const [row] = await db.insert(iconImages).values({ name, contentType: type, data: data.toString("base64"), size: data.length, createdBy: user.id }).returning({ id: iconImages.id });
  await audit(user, "icon_image.uploaded", { detail: name });
  return NextResponse.json({ id: row.id, name });
}
