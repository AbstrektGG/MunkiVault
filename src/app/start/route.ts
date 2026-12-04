import { createSession } from "@/lib/auth";
import { withBase } from "@/lib/base-path";
import { demoUser, isDemo, startDemoClock } from "@/lib/demo";

// Where MunkiWho's "MunkiVault demo" link lands: signs in as the demo administrator and gives the
// visit a full hour before the vault is wiped (lib/demo.ts). Only reachable through the MunkiSee
// gate (src/middleware.ts). On a normal install it is just a link to the dashboard.
export const dynamic = "force-dynamic";

export async function GET() {
  if (isDemo()) {
    const user = await demoUser();
    await createSession(user.id);
    await startDemoClock(true);
  }
  // By hand, with the base path: redirect() in a route handler sends "/" as it is, which under
  // /vault would land on the MunkiWho site instead of the demo. A relative Location keeps the host
  // and scheme the browser used.
  return new Response(null, { status: 303, headers: { location: withBase("/") } });
}
