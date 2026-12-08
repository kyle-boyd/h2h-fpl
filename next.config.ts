import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Keep pages the browser has already loaded (or prefetched on hover) for 30 seconds, so going back, or
    // flicking between matchups you just looked at, is instant. 30s matches how often live points refresh.
    staleTimes: { dynamic: 30, static: 30 },
  },
};

export default nextConfig;
