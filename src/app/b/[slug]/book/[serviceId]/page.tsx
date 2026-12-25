import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { BookingPaused } from "@/components/booking/booking-paused";
import { ServiceSummary } from "@/components/booking/service-summary";
import { TenantHeader } from "@/components/booking/tenant-header";
import { TimePicker } from "@/components/booking/time-picker";
import { withTenant } from "@/lib/db";
import { formatCents } from "@/lib/money";
import { loadTimePicker } from "@/lib/public/time-picker";
import { zoneLabel } from "@/lib/public/zone";
import { getTenantBySlug } from "@/lib/tenancy/resolve-tenant";
import { paymentProvider } from "@/lib/payments/app-deps";

type Props = {
  params: Promise<{ slug: string; serviceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const uuid = z.uuid();
const back = z.object({
  staffId: z.union([z.literal("any"), z.uuid()]).optional(),
  start: z.iso.datetime({ offset: true }).optional(),
});

export const metadata: Metadata = { title: "Choose a time" };

// Step 2 of the booking flow (PRD F6.1): staff and time for one service.
export default async function TimePickerPage({ params, searchParams }: Props) {
  const { slug, serviceId } = await params;
  const tenant = await getTenantBySlug(slug);
  if (!tenant || !uuid.safeParse(serviceId).success) notFound();
  const data = await withTenant(tenant.id, (tx) =>
    loadTimePicker(tx, tenant.id, serviceId, new Date()),
  );
  if (!data) notFound();
  if (data.paused) {
    return (
      <>
        <TenantHeader
          slug={tenant.slug}
          name={tenant.name}
          address={tenant.address}
          logoUrl={tenant.logoUrl}
          variant="flow"
        />
        <main className="mx-auto max-w-flow px-4 py-8 md:py-12">
          <BookingPaused phone={tenant.phone} />
        </main>
      </>
    );
  }
  // "Change time" from the details step brings the choice back; anything malformed is ignored.
  const prior = back.safeParse(await searchParams);
  const initial = prior.success ? prior.data : {};

  return (
    <>
      <TenantHeader
        slug={tenant.slug}
        name={tenant.name}
        address={tenant.address}
        logoUrl={tenant.logoUrl}
        variant="flow"
      />
      <main className="mx-auto flex max-w-flow flex-col gap-8 px-4 py-8 md:py-12">
        <div className="flex flex-col gap-4">
          <h1 className="font-display text-2xl">Choose a time</h1>
          <ServiceSummary
            name={data.service.name}
            durationMin={data.service.durationMin}
            priceCents={data.service.priceCents}
            changeHref={`/b/${tenant.slug}`}
          />
          {data.service.depositCents > 0 ? (
            <p className="text-sm text-ink-muted">
              This service has a {formatCents(data.service.depositCents)} deposit.{" "}
              {paymentProvider()
                ? "You pay it by card after choosing a time, and it comes off your bill."
                : "Online deposits aren't switched on in this demo yet, so nothing is charged."}
            </p>
          ) : null}
        </div>
        <TimePicker
          slug={tenant.slug}
          serviceId={data.service.id}
          tenantZone={data.timezone}
          tenantZoneLabel={zoneLabel(data.timezone, tenant.address.city)}
          staff={data.staff}
          staffWithoutTimes={data.staffWithoutTimes}
          days={data.days}
          initialSlots={data.slots}
          initialStaffId={initial.staffId}
          initialStart={initial.start}
        />
      </main>
    </>
  );
}
