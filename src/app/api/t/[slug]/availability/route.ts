// Public availability for one service (ARCHITECTURE.md section 5). Logic in src/lib/slots.
import { lookupTenantBySlug, withTenant } from "@/lib/db";
import { handleAvailability } from "@/lib/slots/handler";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  return handleAvailability(
    { findTenant: lookupTenantBySlug, withTenant, now: () => new Date() },
    slug,
    new URL(request.url),
  );
}
