import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Resume PDF uploads go through a server action (5 MB cap plus form overhead).
    serverActions: { bodySizeLimit: "6mb" },
  },
};

export default nextConfig;
