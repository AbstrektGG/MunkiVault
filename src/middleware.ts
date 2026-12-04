import { NextResponse, type NextRequest } from "next/server";

// The gate for an instance that sits behind the MunkiSee server and is never reached directly: our
// own hosted vault. MunkiSee lets through only the MunkiWho tenants allowed to open it,
// while signed in, and adds a header with a secret only the two of them know (MunkiSee:
// api/src/services/vaultGate.js). Any request without it gets a plain 404.
//
// On when MUNKIVAULT_GATE_SECRET is set. A normal install leaves it unset, and the gate does nothing.
//
// Also sends old addresses on: Expirations (now on the Dashboard) and Settings, Retention (now Recycle bin and Version history).
export function middleware(req: NextRequest) {
  const secret = gateSecret();
  if (secret !== null) {
    const sent = req.headers.get("x-munkivault-gate") ?? "";
    if (!(secret.length >= 32 && sameText(sent, secret))) {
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

/** The secret requests must carry, or null when this install is not behind a gate. */
function gateSecret(): string | null {
  const secret = process.env.MUNKIVAULT_GATE_SECRET;
  return secret ? secret : null;
}

/** Compares in time that does not depend on where the first difference is. */
function sameText(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  return diff === 0;
}

export const config = { runtime: "nodejs", matcher: "/:path*" };
