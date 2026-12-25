// GET /api/t/{slug}/availability (ARCHITECTURE.md section 5). The tenant comes from the path
// slug only; everything else is read inside withTenant. Answers:
//   200 { timezone, slots: [{ start, end, staffId, staffName }] }, cached 30 s by the CDN per URL;
//   400 { error: "VALIDATION", fieldErrors } for bad parameters;
//   404 { error: "NOT_FOUND" } for an unknown slug, service or staff member (another tenant's IDs
//   included: 404, never 403).
// Times are ISO 8601 with the offset of `timezone`: the `tz` parameter when given (F20), else the
// tenant's zone. Days (`from`, `to`) are always the tenant's days.

import { computeSlots } from "@/lib/availability";
import { isoInZone } from "@/lib/availability/format";
import type { Tx } from "@/lib/db";
import { slugProblem } from "@/lib/tenancy/slug";
import { loadSlotQuery } from "./load";
import { parseAvailabilityParams } from "./params";

export type AvailabilityDeps = {
  findTenant(slug: string): Promise<{ id: string } | null>;
  withTenant<T>(tenantId: string, fn: (tx: Tx) => Promise<T>): Promise<T>;
  now(): Date;
};

export const CACHE_OK = "public, max-age=0, s-maxage=30";

const json = (status: number, body: unknown, cache = "no-store") =>
  Response.json(body, { status, headers: { "cache-control": cache } });

const notFound = () => json(404, { error: "NOT_FOUND" });

export async function handleAvailability(
  deps: AvailabilityDeps,
  slug: string,
  url: URL,
): Promise<Response> {
  try {
    if (slugProblem(slug)) return notFound();
    const parsed = parseAvailabilityParams(url.searchParams);
    if (!parsed.ok) return json(400, { error: "VALIDATION", fieldErrors: parsed.fieldErrors });
    const { params } = parsed;

    const tenant = await deps.findTenant(slug);
    if (!tenant) return notFound();
    const now = deps.now();
    const query = await deps.withTenant(tenant.id, (tx) =>
      loadSlotQuery(tx, tenant.id, params, now),
    );
    if (!query) return notFound();

    const timezone = params.tz ?? query.timezone;
    const slots = computeSlots(query).map((s) => ({
      start: isoInZone(s.start, timezone),
      end: isoInZone(s.end, timezone),
      staffId: s.staffId,
      staffName: s.staffName,
    }));
    return json(200, { timezone, slots }, CACHE_OK);
  } catch (error) {
    // Details stay in the server log; the client gets a plain answer.
    console.error("availability:", error instanceof Error ? error.message : "unknown error");
    return json(500, { error: "UNAVAILABLE" });
  }
}
