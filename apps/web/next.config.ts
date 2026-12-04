import type { NextConfig } from "next";

const config: NextConfig = {
  // docs/03 §3.1 Next 16: Turbopack default; no webpack key; typed routes on.
  typedRoutes: true,
  // Caching is opt-in (cacheComponents); money reads never cache.
  cacheComponents: true,
  // Partial prefetching pairs with Cache Components (docs/03 §3.1).
  partialPrefetching: true,
  images: {
    // ImageKit is the only allowed remote host (docs/14, docs/16).
    remotePatterns: [{ protocol: "https", hostname: "ik.imagekit.net", pathname: "/**" }],
  },
};

export default config;
