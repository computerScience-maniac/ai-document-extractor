import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep the project root clean: no generated helper files during `next dev`.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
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
