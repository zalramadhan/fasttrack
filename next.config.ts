import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  allowedDevOrigins: [
    "ais-dev-vmiavyz3vqz2yxbwhb7m75-385666121617.asia-east1.run.app",
    "ais-pre-vmiavyz3vqz2yxbwhb7m75-385666121617.asia-east1.run.app",
    "*.run.app",
  ],
  experimental: {
    // proxy.ts clones request bodies; the default 10 MB cap truncated uploads.
    proxyClientMaxBodySize: "450mb",
  },
};

export default nextConfig;
