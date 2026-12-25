import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { InvalidLinkPage } from "@/components/booking/invalid-link";
import { RescheduleForm } from "@/components/booking/manage-forms";
import { TenantHeader } from "@/components/booking/tenant-header";
import { selfService } from "@/lib/booking/policy";
import { withTenant } from "@/lib/db";
import { staff } from "@/lib/db/schema";
import { loadManage } from "@/lib/public/manage";
import { clockOf, longDateOf } from "@/lib/public/slot-format";
import { zoneLabel } from "@/lib/public/zone";
import { getTenantBySlug } from "@/lib/tenancy/resolve-tenant";
import { rescheduleAction } from "../../actions";
import { Keep } from "@/components/ui/keep";

type Props = {
  params: Promise<{ slug: string; token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export const metadata: Metadata = {
  title: "Move your appointment",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

const choice = z.object({
  staffId: z.union([z.literal("any"), z.uuid()]),
  start: z.iso.datetime({ offset: true }),
});

export default async function RescheduleConfirmPage({ params, searchParams }: Props) {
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
  const parsed = choice.safeParse(await searchParams);
  if (!parsed.success) redirect(`${managePath}/reschedule`);
  const { booking, timezone: zone } = manage;
  if (!selfService(booking, manage.windowHours, now).allowed) redirect(managePath);
  const start = new Date(parsed.data.start).toISOString();
  const [person] =
    parsed.data.staffId === "any"
      ? []
      : await withTenant(tenant.id, (tx) =>
          tx
            .select({ name: staff.displayName })
            .from(staff)
            .where(and(eq(staff.id, parsed.data.staffId), eq(staff.active, true))),
        );
  const label = zoneLabel(zone, tenant.address.city);

  return (
    <>
      {header}
      <main className="mx-auto flex max-w-flow flex-col gap-8 px-4 py-8 md:py-12">
        <h1 className="font-display text-2xl">
          Move <Keep>your appointment?</Keep>
        </h1>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 border-y border-rule py-4">
          <dt className="text-ink-muted">From</dt>
          <dd className="num text-ink-muted line-through decoration-1">
            {longDateOf(booking.startAt, zone)}, {clockOf(booking.startAt, zone)} with{" "}
            {booking.staffName}
          </dd>
          <dt className="text-ink-muted">To</dt>
          <dd className="num">
            {longDateOf(start, zone)}, {clockOf(start, zone)} {label}
            <span className="block">
              with {person?.name ?? (parsed.data.staffId === "any" ? "whoever is free" : "—")}
            </span>
          </dd>
          <dt className="text-ink-muted">Service</dt>
          <dd>{booking.serviceName}</dd>
        </dl>
        <RescheduleForm
          action={rescheduleAction.bind(null, tenant.slug, token)}
          staffId={parsed.data.staffId}
          start={start}
          zone={zone}
          slug={tenant.slug}
          serviceId={booking.serviceId}
          confirmPath={`${managePath}/reschedule/confirm`}
          pickerHref={`${managePath}/reschedule`}
        />
      </main>
    </>
  );
}
