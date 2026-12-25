import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { InvalidLinkPage } from "@/components/booking/invalid-link";
import { CancelForm } from "@/components/booking/manage-forms";
import { TenantHeader } from "@/components/booking/tenant-header";
import { selfService } from "@/lib/booking/policy";
import { loadManage } from "@/lib/public/manage";
import { clockOf, longDateOf } from "@/lib/public/slot-format";
import { getTenantBySlug } from "@/lib/tenancy/resolve-tenant";
import { cancelAction } from "../actions";
import { Keep } from "@/components/ui/keep";

type Props = { params: Promise<{ slug: string; token: string }> };

export const metadata: Metadata = {
  title: "Cancel your appointment",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

// Cancel asks first (PRD F8.5): a page of its own, so it works without JavaScript too.
export default async function CancelPage({ params }: Props) {
  const { slug, token } = await params;
  const tenant = await getTenantBySlug(slug);
  if (!tenant) notFound();
  const now = new Date();
  const manage = await loadManage(tenant.id, token, now);
  const header = (
    <TenantHeader
      slug={tenant.slug}
      name={tenant.name}
      address={tenant.address}
      logoUrl={tenant.logoUrl}
      variant="flow"
    />
  );
  if (!manage) {
    return (
      <>
        {header}
        <InvalidLinkPage slug={tenant.slug} name={tenant.name} phone={tenant.phone} />
      </>
    );
  }
  const managePath = `/b/${tenant.slug}/m/${token}`;
  const { booking, timezone: zone } = manage;
  if (!selfService(booking, manage.windowHours, now).allowed) redirect(managePath);
  return (
    <>
      {header}
      <main className="mx-auto flex max-w-flow flex-col gap-6 px-4 py-8 md:py-12">
        <h1 className="font-display text-2xl">
          Cancel <Keep>this appointment?</Keep>
        </h1>
        <p className="num border-y border-rule py-4">
          {booking.serviceName} with {booking.staffName}, {longDateOf(booking.startAt, zone)},{" "}
          {clockOf(booking.startAt, zone)}
        </p>
        <p>The time will be freed for someone else. You can book again any time.</p>
        {booking.depositCents > 0 && booking.depositStatus !== "paid" ? (
          <p className="text-sm text-ink-muted">
            No deposit was taken, so there is nothing to refund.
          </p>
        ) : null}
        <CancelForm action={cancelAction.bind(null, tenant.slug, token)} keepHref={managePath} />
      </main>
    </>
  );
}
