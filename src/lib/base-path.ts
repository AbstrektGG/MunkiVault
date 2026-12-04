// The path MunkiVault is served under, such as "/munkivault" for our hosted vault at app.munkiwho.com/munkivault/.
// Empty for a normal install at the root of its own address.
//
// Set at build time with MUNKIVAULT_BASE_PATH (next.config.mjs passes it through as
// NEXT_PUBLIC_BASE_PATH). Next.js adds it to <Link>, redirect() and its own assets by itself; this is
// for the few places that build a URL by hand: fetch() calls, image sources, a plain form, the
// browser-side cookies and the .rdp download link.
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export const withBase = (path: string) => `${BASE_PATH}${path}`;

/** Cookies are scoped to the app's own path, so a vault under /munkivault sets nothing for the rest of the site. */
export const COOKIE_PATH = BASE_PATH || "/";
