// robots — storefront is indexable; drafts/owner paths are not (docs/roadmap Phase 7).
import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/auth", "/portal", "/owner", "/admin", "/_next"],
    },
    sitemap: "/sitemap.xml",
  };
}
