// The tenant for a public page comes from the /b/{slug} path only: no host header, no cookie,
// no middleware (PRD F1.2). Resolved once per request (React cache) through the security definer
// lookup; nothing is cached across requests yet.

import { connection } from "next/server";
import { cache } from "react";
import { lookupTenantBySlug, type PublicTenant } from "@/lib/db";
import { safeAccentHex } from "@/lib/tenant-colors";
import { slugProblem } from "./slug";

export type ResolvedTenant = PublicTenant & { accentHex: string };

export const getTenantBySlug = cache(async (slug: string): Promise<ResolvedTenant | null> => {
  // Malformed and reserved slugs never reach the database.
  if (slugProblem(slug)) return null;
  // Render per request: the page depends on database rows, not on the URL alone.
  await connection();
  const tenant = await lookupTenantBySlug(slug);
  if (!tenant) return null;
  // The database checks accent_hex too; check again before it reaches a style attribute.
  const accentHex = safeAccentHex(tenant.accentHex);
  if (!accentHex) throw new Error("Tenant accent color is not a 6-digit hex value.");
  return { ...tenant, accentHex };
});
