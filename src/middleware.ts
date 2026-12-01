import { NextResponse, type NextRequest } from "next/server";

// The MunkiVault demo is not public. It is reached only through the MunkiSee server, which lets
// through our own MunkiWho tenant while signed in, and adds this header with a secret only the two
// of them know (MunkiSee: api/src/services/vaultDemo.js). Any request without it gets a plain 404.
//
// Does nothing on a normal install (MUNKIVAULT_DEMO is not "on").
export function middleware(req: NextRequest) {
  if (process.env.MUNKIVAULT_DEMO !== "on") return NextResponse.next();
  const secret = process.env.MUNKIVAULT_DEMO_GATE_SECRET ?? "";
  if (secret.length >= 32 && sameText(req.headers.get("x-munkivault-demo-gate") ?? "", secret)) return NextResponse.next();
  return new NextResponse("Not found", { status: 404, headers: { "content-type": "text/plain" } });
}

/** Compares in time that does not depend on where the first difference is. */
function sameText(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  return diff === 0;
}

export const config = { runtime: "nodejs", matcher: "/:path*" };
