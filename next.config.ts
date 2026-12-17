import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep the project root clean: no generated helper files during `next dev`.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
  // `next dev` refuses its scripts and live-reload connection to any host but
  // localhost, so a phone opening http://192.168.x.x:3000 got the page without
  // its JavaScript (nothing clickable). Allows devices on the local network.
  // Development only: production builds ignore this setting.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*"],
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
