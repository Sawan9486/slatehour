// Tenant slugs (PRD F1.4). The same pattern and reserved list are a check constraint on
// tenants.slug, so the database rejects what this rejects.

export const SLUG_PATTERN = /^[a-z0-9-]{3,40}$/;

/** Paths a tenant could otherwise shadow, now or later. */
export const RESERVED_SLUGS = [
  "www",
  "app",
  "api",
  "admin",
  "dashboard",
  "signin",
  "styleguide",
  "b",
  "m",
] as const;

const reserved: ReadonlySet<string> = new Set(RESERVED_SLUGS);

export type SlugProblem = "format" | "reserved";

export function slugProblem(slug: string): SlugProblem | null {
  if (!SLUG_PATTERN.test(slug)) return "format";
  if (reserved.has(slug)) return "reserved";
  return null;
}

export function isValidTenantSlug(slug: string): boolean {
  return slugProblem(slug) === null;
}
