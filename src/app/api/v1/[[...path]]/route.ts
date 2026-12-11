import { NextResponse, type NextRequest } from "next/server";
import { ApiError, authenticate } from "@/lib/api-keys";
import { handleApi } from "@/lib/api";
import { openApiSpec } from "@/lib/api-spec";
import { clientIp } from "@/lib/auth";
import { BASE_PATH } from "@/lib/base-path";

export const dynamic = "force-dynamic";

const MAX_BODY = 2 * 1024 * 1024;

// REST API. Authenticated only by API key (never by the browser session cookie), so it needs no
// cross-site request protection. Every response is JSON.
async function handle(req: NextRequest, ctx: { params: Promise<{ path?: string[] }> }) {
  const path = ((await ctx.params).path ?? []).map(decodeURIComponent);
  // The app's public base, including the path it is served under, for links in responses.
  const app = process.env.APP_URL?.replace(/\/$/, "") || req.nextUrl.origin;
  const origin = BASE_PATH && !app.endsWith(BASE_PATH) ? app + BASE_PATH : app;
  if (req.method === "GET" && (path.length === 0 || (path.length === 1 && path[0] === "openapi.json"))) {
    return NextResponse.json(openApiSpec(origin));
  }
  const headers: Record<string, string> = {};
  try {
    const caller = await authenticate(req.headers, await clientIp());
    headers["X-RateLimit-Remaining"] = String(caller.limit.remaining);
    headers["X-RateLimit-Reset"] = String(caller.limit.reset);
    let body: unknown;
    if (req.method === "POST" || req.method === "PATCH" || req.method === "PUT") {
      const text = await req.text();
      if (text.length > MAX_BODY) throw new ApiError(413, "The request body is too large (2 MB at most).", "too_large");
      if (text.trim()) {
        try { body = JSON.parse(text); } catch { throw new ApiError(400, "The request body is not valid JSON.", "invalid"); }
        if (typeof body !== "object" || body === null || Array.isArray(body)) throw new ApiError(400, "The request body must be a JSON object.", "invalid");
      }
    }
    const res = await handleApi(caller, { method: req.method, path, query: req.nextUrl.searchParams, body, origin });
    return NextResponse.json(res.body, { status: res.status, headers });
  } catch (err) {
    if (err instanceof ApiError) {
      const retry = (err as ApiError & { retryAfter?: number }).retryAfter;
      if (retry) headers["Retry-After"] = String(retry);
      if (err.status === 401) headers["WWW-Authenticate"] = 'Bearer realm="MunkiVault API"';
      return NextResponse.json({ error: { code: err.code, message: err.message } }, { status: err.status, headers });
    }
    console.error("API error", req.method, path.join("/"), err);
    return NextResponse.json({ error: { code: "server_error", message: "Something went wrong on the server." } }, { status: 500, headers });
  }
}

export { handle as GET, handle as POST, handle as PATCH, handle as PUT, handle as DELETE };
