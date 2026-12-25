import type { MetadataRoute } from "next";
import { env } from "@/env";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", "/b/juniper-row", "/b/stonecrop", "/terms", "/privacy"].map((path) => ({
    url: new URL(path, env.NEXT_PUBLIC_APP_URL).toString(),
  }));
}
