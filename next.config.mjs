// MUNKIVAULT_BASE_PATH serves the app under a sub-path, for example "/munkivault" for our hosted vault at
// app.munkiwho.com/munkivault/. It is fixed at build time: changing it means building again.
const basePath = (process.env.MUNKIVAULT_BASE_PATH ?? "").replace(/\/+$/, "");
if (basePath && !/^\/[a-z0-9-]+(\/[a-z0-9-]+)*$/.test(basePath)) {
  throw new Error(`MUNKIVAULT_BASE_PATH must look like /vault (got "${basePath}")`);
}

const config = {
  poweredByHeader: false,
  basePath: basePath || undefined,
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Cache-Control", value: "no-store" },
        ],
      },
    ];
  },
};

export default config;
