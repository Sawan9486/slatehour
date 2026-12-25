import type { CSSProperties, ReactNode } from "react";
import { notFound } from "next/navigation";
import { TenantFooter } from "@/components/booking/tenant-footer";
import { EarlyTaps } from "@/components/early/early-taps";
import { DemoBanner } from "@/components/ui/demo-banner";
import { tenantCopy } from "@/lib/tenancy/copy";
import { getTenantBySlug } from "@/lib/tenancy/resolve-tenant";

// Resolves the tenant from the path once per request. Unknown, malformed and reserved slugs get
// the styled 404 with a real 404 status. Only --tenant-accent comes from the tenant; the wash and
// hover shade are derived from it in tokens.css (.tenant-derived).
export default async function TenantLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const tenant = await getTenantBySlug(slug);
  if (!tenant) notFound();
  // The footer note doesn't depend on the policy window, so any value will do here.
  const copy = tenantCopy(tenant.slug, 24);
  return (
    <div
      className="tenant-derived flex min-h-dvh flex-col"
      data-tenant={tenant.slug}
      style={{ "--tenant-accent": tenant.accentHex } as CSSProperties}
    >
      <EarlyTaps />
      <DemoBanner />
      <div className="flex-1">{children}</div>
      <TenantFooter slug={tenant.slug} note={copy.footerNote} />
    </div>
  );
}
