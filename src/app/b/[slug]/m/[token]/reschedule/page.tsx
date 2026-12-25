import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { InvalidLinkPage } from "@/components/booking/invalid-link";
import { ServiceSummary } from "@/components/booking/service-summary";
import { TenantHeader } from "@/components/booking/tenant-header";
import { TimePicker } from "@/components/booking/time-picker";
import { selfService } from "@/lib/booking/policy";
import { withTenant } from "@/lib/db";
import { loadManage } from "@/lib/public/manage";
import { clockOf, longDateOf } from "@/lib/public/slot-format";
import { loadTimePicker, staffSlots } from "@/lib/public/time-picker";
import { zoneLabel } from "@/lib/public/zone";
import { getTenantBySlug } from "@/lib/tenancy/resolve-tenant";

type Props = { params: Promise<{ slug: string; token: string }> };

export const metadata: Metadata = {
  title: "Choose a new time",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

// Reschedule (PRD F8.4): the same time picker, for the same service. The booking's own time
// doesn't block its new one.
export default async function ReschedulePage({ params }: Props) {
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
  const { booking, timezone: zone } = manage;
  const managePath = `/b/${tenant.slug}/m/${token}`;
  if (!selfService(booking, manage.windowHours, now).allowed) redirect(managePath);

  const exclude = { excludeBookingId: booking.id };
  const picker = await withTenant(tenant.id, async (tx) => {
    const data = await loadTimePicker(tx, tenant.id, booking.serviceId, now, exclude);
    const own = await staffSlots(tx, tenant.id, booking.serviceId, booking.staffId, now, exclude);
    return data ? { data, own } : null;
  });
  if (!picker) redirect(managePath);
  const { data, own } = picker;
  const ownIsBookable = data.staff.some((p) => p.id === booking.staffId);

  return (
    <>
      {header}
      <main className="mx-auto flex max-w-flow flex-col gap-8 px-4 py-8 md:py-12">
        <div className="flex flex-col gap-4">
          <h1 className="font-display text-2xl">Choose a new time</h1>
          <p className="num text-ink-muted">
            Now: {longDateOf(booking.startAt, zone)}, {clockOf(booking.startAt, zone)} with{" "}
            {booking.staffName}
          </p>
          <ServiceSummary
            name={data.service.name}
            durationMin={data.service.durationMin}
            priceCents={data.service.priceCents}
            changeHref={managePath}
            changeLabel="Keep the current time"
          />
        </div>
        <TimePicker
          slug={tenant.slug}
          serviceId={booking.serviceId}
          tenantZone={zone}
          tenantZoneLabel={zoneLabel(zone, tenant.address.city)}
          staff={data.staff}
          staffWithoutTimes={data.staffWithoutTimes}
          days={data.days}
          initialSlots={data.slots}
          initialStaffId={ownIsBookable ? booking.staffId : undefined}
          seed={ownIsBookable ? { [booking.staffId]: own } : undefined}
          continuePath={`${managePath}/reschedule/confirm`}
        />
      </main>
    </>
  );
}
