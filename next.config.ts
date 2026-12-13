import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Garmin FIT SDK is server-only; keep it out of the client bundle.
  serverExternalPackages: ["@garmin/fitsdk"],
  // The service worker must never be cached, or app updates wait on it.
  async headers() {
    return [{ source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }, { key: "Service-Worker-Allowed", value: "/" }] }];
  },
};

export default nextConfig;
