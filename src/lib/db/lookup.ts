import type pg from "pg";
import type { Address } from "./schema";

/** The public columns of a tenant, as lookup.tenant_public_by_slug returns them. */
export type PublicTenant = {
  id: string;
  slug: string;
  name: string;
  timezone: string;
  phone: string | null;
  email: string | null;
  address: Address;
  intro: string;
  accentHex: string;
  logoUrl: string | null;
  coverUrl: string | null;
};

type Row = {
  id: string;
  slug: string;
  name: string;
  timezone: string;
  phone: string | null;
  email: string | null;
  address: Address;
  intro: string;
  accent_hex: string;
  logo_url: string | null;
  cover_url: string | null;
};

/** Runs before the tenant is known, so not inside withTenant: the function is security definer. */
export async function tenantPublicBySlug(
  pool: pg.Pool,
  slug: string,
): Promise<PublicTenant | null> {
  const { rows } = await pool.query<Row>("select * from lookup.tenant_public_by_slug($1)", [slug]);
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    timezone: r.timezone,
    phone: r.phone,
    email: r.email,
    address: r.address,
    intro: r.intro,
    accentHex: r.accent_hex,
    logoUrl: r.logo_url,
    coverUrl: r.cover_url,
  };
}

export type UserMembership = {
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  role: "owner" | "staff";
  staffId: string | null;
};

/** For sign-in. */
export async function membershipsForUser(pool: pg.Pool, userId: string): Promise<UserMembership[]> {
  const { rows } = await pool.query<{
    tenant_id: string;
    tenant_slug: string;
    tenant_name: string;
    role: "owner" | "staff";
    staff_id: string | null;
  }>("select * from lookup.memberships_for_user($1)", [userId]);
  return rows.map((r) => ({
    tenantId: r.tenant_id,
    tenantSlug: r.tenant_slug,
    tenantName: r.tenant_name,
    role: r.role,
    staffId: r.staff_id,
  }));
}

/** Every tenant's ID, for the scheduled jobs (migration 0008). IDs only. */
export async function tenantIds(pool: pg.Pool): Promise<string[]> {
  const { rows } = await pool.query<{ id: string }>("select id from lookup.tenant_ids()");
  return rows.map((r) => r.id);
}
