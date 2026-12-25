import type { MetadataRoute } from "next";
import { env } from "@/env";

/** The public pages may be listed; the dashboard, sign-in and one-booking pages may not. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/dashboard", "/signin", "/b/*/m/", "/b/*/confirmed/", "/b/*/pay/"],
    },
    sitemap: new URL("/sitemap.xml", env.NEXT_PUBLIC_APP_URL).toString(),
  };
}
