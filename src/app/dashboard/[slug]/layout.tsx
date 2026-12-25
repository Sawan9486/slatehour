import type { Metadata } from "next";
import type { ReactNode } from "react";
import { connection } from "next/server";
import { PastDueBanner } from "@/components/dashboard/past-due-banner";
import { DashboardShell } from "@/components/dashboard/shell";
import { EarlyTaps } from "@/components/early/early-taps";
import { DemoBanner } from "@/components/ui/demo-banner";
import { ToastProvider } from "@/components/ui/toast";
import { env } from "@/env";
import { pastDue } from "@/lib/billing/past-due";
import { withTenant } from "@/lib/db";
import { dashboardAccess } from "@/lib/dashboard/access";
import { outboxToday, tenantFacts } from "@/lib/dashboard/queries";
import { outboxScope } from "@/lib/outbox/access";

export const metadata: Metadata = {
  title: { default: "Dashboard", template: "%s · Dashboard · Slatehour" },
  robots: { index: false },
};

type Props = { children: ReactNode; params: Promise<{ slug: string }> };

// Every page under /dashboard/{slug}: the business is one of the signed-in user's memberships
// (lib/dashboard/access.ts); each page and action checks again for itself.
export default async function DashboardLayout({ children, params }: Props) {
  await connection();
  const { slug } = await params;
  const access = await dashboardAccess(slug, `/dashboard/${slug}`);
  const now = new Date();
  const facts = await withTenant(access.tenantId, async (tx) => {
    const tenant = await tenantFacts(tx, access.tenantId);
    const count = env.DEMO_MODE
      ? await outboxToday(tx, tenant.timezone, now, outboxScope(access).staffId)
      : null;
    return { tenant, count };
  });
  return (
    <>
      <EarlyTaps />
      <DemoBanner />
      <PastDueBanner
        due={pastDue(facts.tenant, now)}
        zone={facts.tenant.timezone}
        billingHref={`/dashboard/${access.tenantSlug}/billing`}
        owner={access.role === "owner"}
      />
      <DashboardShell
        base={`/dashboard/${access.tenantSlug}`}
        tenantName={facts.tenant.name}
        memberRole={access.role}
        userLabel={access.user.name ?? access.user.email}
        memberships={access.memberships}
        currentSlug={access.tenantSlug}
        outboxCount={facts.count}
      >
        <ToastProvider>{children}</ToastProvider>
      </DashboardShell>
    </>
  );
}
