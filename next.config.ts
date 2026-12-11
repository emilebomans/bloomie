import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Garmin FIT SDK is server-only; keep it out of the client bundle.
  serverExternalPackages: ["@garmin/fitsdk"],
};

export default nextConfig;
