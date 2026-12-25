import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { BookingPaused } from "@/components/booking/booking-paused";
import { DetailsForm } from "@/components/booking/details-form";
import { paymentProvider } from "@/lib/payments/app-deps";
import { PolicyCard } from "@/components/booking/policy-card";
import { TenantHeader } from "@/components/booking/tenant-header";
import { billingStanding, depositOn } from "@/lib/billing/standing";
import { withTenant } from "@/lib/db";
import { services, staff, tenants } from "@/lib/db/schema";
import { formatCents } from "@/lib/money";
import { formatUsPhone } from "@/lib/phone";
import { slotChoice } from "@/lib/public/booking-form";
import { clockOf, longDateOf } from "@/lib/public/slot-format";
import { zoneLabel, zoneName } from "@/lib/public/zone";
import { tenantCopy } from "@/lib/tenancy/copy";
import { getTenantBySlug } from "@/lib/tenancy/resolve-tenant";
import { submitBooking } from "./actions";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export const metadata: Metadata = { title: "Your details" };

// Step 3 of the booking flow (PRD F6.4). The slot comes from the time picker's URL; the server
// checks it again when the form is sent.
export default async function DetailsPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const tenant = await getTenantBySlug(slug);
  if (!tenant) notFound();
  const parsed = slotChoice.safeParse(await searchParams);
  if (!parsed.success) redirect(`/b/${tenant.slug}`);
  const slot = parsed.data;

  const data = await withTenant(tenant.id, async (tx) => {
    const [service] = await tx
      .select({
        name: services.name,
        durationMin: services.durationMin,
        priceCents: services.priceCents,
        depositCents: services.depositCents,
      })
      .from(services)
      .where(and(eq(services.id, slot.serviceId), eq(services.active, true)));
    const [settings] = await tx
      .select({ window: tenants.cancellationWindowHours, timezone: tenants.timezone })
      .from(tenants)
      .where(eq(tenants.id, tenant.id));
    const [person] =
      slot.staffId === "any"
        ? []
        : await tx
            .select({ name: staff.displayName })
            .from(staff)
            .where(and(eq(staff.id, slot.staffId), eq(staff.active, true)));
    const standing = await billingStanding(tx, tenant.id, new Date());
    return {
      service: service && {
        ...service,
        depositCents: depositOn(standing, service.depositCents),
      },
      settings,
      person,
      paused: standing.paused,
    };
  });
  if (!data.service || !data.settings) notFound();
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
  if (slot.staffId !== "any" && !data.person) notFound();

  const zone = data.settings.timezone;
  const copy = tenantCopy(tenant.slug, data.settings.window);
  const pickerHref = `/b/${tenant.slug}/book/${slot.serviceId}?${new URLSearchParams({
    staffId: slot.staffId,
    start: slot.start.toISOString(),
  })}`;
  const start = slot.start.toISOString();
  const label = zoneLabel(zone, tenant.address.city);

  return (
    <>
      <TenantHeader
        slug={tenant.slug}
        name={tenant.name}
        address={tenant.address}
        logoUrl={tenant.logoUrl}
        variant="flow"
      />
      <main className="mx-auto grid w-full max-w-home gap-12 px-4 py-8 md:py-12 lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)] lg:gap-16">
        <div className="flex max-w-form flex-col gap-8">
          <h1 className="font-display text-2xl">Your details</h1>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 border-y border-rule py-4">
            <dt className="text-ink-muted">Service</dt>
            <dd>
              {data.service.name}{" "}
              <span className="num text-sm text-ink-muted">
                {data.service.durationMin} min · {formatCents(data.service.priceCents)}
              </span>
            </dd>
            <dt className="text-ink-muted">When</dt>
            <dd className="num">
              {longDateOf(start, zone)}, {clockOf(start, zone)}{" "}
              <span className="text-ink-muted">{label}</span>
              {slot.tz ? (
                <span className="block text-sm text-ink-muted">
                  {longDateOf(start, slot.tz)}, {clockOf(start, slot.tz)} {zoneName(slot.tz)}
                </span>
              ) : null}
            </dd>
            <dt className="text-ink-muted">With</dt>
            <dd>{data.person?.name ?? "Anyone available"}</dd>
          </dl>
          <DetailsForm
            slug={tenant.slug}
            serviceId={slot.serviceId}
            staffId={slot.staffId}
            start={start}
            tz={slot.tz}
            tenantZone={zone}
            zoneLabel={label}
            noteHint={copy.noteHint}
            depositCents={data.service.depositCents}
            depositsOnline={paymentProvider() !== null}
            pickerHref={pickerHref}
            action={submitBooking.bind(null, tenant.slug)}
          />
        </div>
        <aside aria-label="Cancellation policy" className="lg:pt-20">
          <PolicyCard
            policyLine={copy.policyLine}
            depositLine={
              data.service.depositCents > 0 ? (copy.depositLine ?? undefined) : undefined
            }
            windowHours={data.settings.window}
            phone={tenant.phone ? formatUsPhone(tenant.phone) : ""}
          />
        </aside>
      </main>
    </>
  );
}
