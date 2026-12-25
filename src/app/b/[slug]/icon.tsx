// PRD F17.4; drawn in lib/tenancy/brand-image.tsx.
import { tenantIcon } from "@/lib/tenancy/brand-image";
import { getTenantBySlug } from "@/lib/tenancy/resolve-tenant";

export const size = { width: 64, height: 64 };
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const tenant = await getTenantBySlug((await params).slug);
  return tenant ? tenantIcon(tenant) : new Response("Not found", { status: 404 });
}
