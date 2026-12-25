// PRD F17.4; drawn in lib/tenancy/brand-image.tsx.
import { tenantCard } from "@/lib/tenancy/brand-image";
import { getTenantBySlug } from "@/lib/tenancy/resolve-tenant";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "The business's name and address";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const tenant = await getTenantBySlug((await params).slug);
  return tenant ? tenantCard(tenant) : new Response("Not found", { status: 404 });
}
