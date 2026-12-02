import { NextResponse, type NextRequest } from "next/server";

// The MunkiVault demo is not public. It is reached only through the MunkiSee server, which lets
// through our own MunkiWho tenant while signed in, and adds this header with a secret only the two
// of them know (MunkiSee: api/src/services/vaultDemo.js). Any request without it gets a plain 404.
//
// The gate does nothing on a normal install (MUNKIVAULT_DEMO is not "on").
//
// Also sends old addresses on: Expirations (now on the Dashboard) and Settings, Retention (now Recycle bin and Version history).
export function middleware(req: NextRequest) {
  if (process.env.MUNKIVAULT_DEMO === "on") {
    const secret = process.env.MUNKIVAULT_DEMO_GATE_SECRET ?? "";
    if (!(secret.length >= 32 && sameText(req.headers.get("x-munkivault-demo-gate") ?? "", secret))) {
      return new NextResponse("Not found", { status: 404, headers: { "content-type": "text/plain" } });
    }
  }
  if (req.nextUrl.pathname === "/admin/retention") {
    const to = req.nextUrl.clone();
    to.pathname = "/admin/recycle-bin";
    return NextResponse.redirect(to, 308);
  }
  if (req.nextUrl.pathname === "/expirations") {
    const to = req.nextUrl.clone();
    const days = Number(to.searchParams.get("days"));
    to.pathname = "/";
    to.search = Number.isInteger(days) && days > 0 ? `?days=${days}` : "";
    to.hash = "expirations";
    return NextResponse.redirect(to, 308);
  }
  return NextResponse.next();
}

/** Compares in time that does not depend on where the first difference is. */
function sameText(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  return diff === 0;
}

export const config = { runtime: "nodejs", matcher: "/:path*" };
