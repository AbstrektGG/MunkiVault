import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { iconImages } from "@/db/schema";
import { currentUser } from "@/lib/auth";
import { isUuid } from "@/lib/access";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ iconId: string }> }) {
  if (!(await currentUser())) return new NextResponse("Sign in first.", { status: 401 });
  const { iconId } = await params;
  if (!isUuid(iconId)) return new NextResponse("Not found", { status: 404 });
  const [img] = await db.select().from(iconImages).where(eq(iconImages.id, iconId)).limit(1);
  if (!img) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(Buffer.from(img.data, "base64")), {
    headers: {
      "Content-Type": img.contentType,
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
