import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AppointmentCard } from "@/components/booking/appointment-card";
import { PolicyCard } from "@/components/booking/policy-card";
import { addressLine, TenantHeader } from "@/components/booking/tenant-header";
import { env } from "@/env";
import { depositNote } from "@/lib/booking/deposit";
import { hashManageToken } from "@/lib/booking/tokens";
import { withTenant } from "@/lib/db";
import { formatUsPhone } from "@/lib/phone";
import { bookingLinks } from "@/lib/public/booking-links";
import { bookingByTokenHash, TOKEN_SHAPE } from "@/lib/public/booking-view";
import { clockOf, longDateOf } from "@/lib/public/slot-format";
import { zoneLabel, zoneName } from "@/lib/public/zone";
import { tenantCopy } from "@/lib/tenancy/copy";
import { getTenantBySlug } from "@/lib/tenancy/resolve-tenant";
import { confirmCookie } from "@/lib/public/confirm-cookie";
import { eq } from "drizzle-orm";
import { tenants } from "@/lib/db/schema";
import { Keep } from "@/components/ui/keep";

type Props = { params: Promise<{ slug: string; id: string }> };

// The page holds the manage link: keep it out of the Referer header of any link followed.
export const metadata: Metadata = { title: "Booked", referrer: "no-referrer" };

// Confirmation (PRD F6.7). Shown to the browser that booked: the details action left the manage
// token in a cookie scoped to this path for two hours. Without it the page says so and shows
// nothing about the booking.
export default async function ConfirmedPage({ params }: Props) {
  const { slug, id } = await params;
  const tenant = await getTenantBySlug(slug);
  if (!tenant || !z.uuid().safeParse(id).success) notFound();
  const token = (await cookies()).get(confirmCookie(tenant.slug, id).name)?.value;
  const pepper = env.TOKEN_PEPPER;

  const found =
    token && pepper && TOKEN_SHAPE.test(token)
      ? await withTenant(tenant.id, async (tx) => {
          const booking = await bookingByTokenHash(
            tx,
            hashManageToken(token, pepper),
            new Date(),
            id,
          );
          const [settings] = await tx
            .select({ window: tenants.cancellationWindowHours, timezone: tenants.timezone })
            .from(tenants)
            .where(eq(tenants.id, tenant.id));
          return booking && settings ? { booking, settings } : null;
        })
      : null;

  const header = (
    <TenantHeader
      slug={tenant.slug}
      name={tenant.name}
      address={tenant.address}
      logoUrl={tenant.logoUrl}
      variant="flow"
    />
  );
  if (!found || !token) {
    return (
      <>
        {header}
        <main className="mx-auto flex max-w-flow flex-col gap-4 px-4 py-12">
          <h1 className="font-display text-2xl">
            This confirmation <Keep>has closed</Keep>
          </h1>
          <p>
            For privacy, this page shows only for two hours after booking, in the browser you booked
            from. Your booking isn&apos;t affected.
          </p>
          <a
            href={`/b/${tenant.slug}`}
            className="self-start text-accent underline underline-offset-4 hover:text-accent-deep"
          >
            Back to {tenant.name}
          </a>
        </main>
      </>
    );
  }

  const { booking, settings } = found;
  const zone = settings.timezone;
  const copy = tenantCopy(tenant.slug, settings.window);
  const links = bookingLinks(tenant.slug, token);
  const deposit = depositNote(booking.depositCents, booking.depositStatus, booking.status);
  const local = booking.clientTimezone;

  return (
    <>
      {header}
      <main className="mx-auto grid w-full max-w-home gap-8 px-4 py-8 md:py-12 lg:grid-cols-12 lg:gap-x-12">
        <div className="flex flex-col gap-8 lg:col-span-8">
          <h1 className="font-display text-2xl">
            {booking.status === "canceled" ? "This booking is canceled" : "You're booked"}
          </h1>
          <AppointmentCard
            state={booking.status === "canceled" ? "canceled" : "confirmed"}
            tenantName={tenant.name}
            dateLabel={longDateOf(booking.startAt, zone)}
            timeLabel={`${clockOf(booking.startAt, zone)} – ${clockOf(booking.endAt, zone)}`}
            zoneLabel={zoneLabel(zone, tenant.address.city)}
            localTimeLabel={
              local
                ? `${clockOf(booking.startAt, local)} – ${clockOf(booking.endAt, local)} ${zoneName(local)}`
                : undefined
            }
            serviceName={booking.serviceName}
            staffName={booking.staffName}
            address={addressLine(tenant.address)}
            links={links}
            notes={
              copy.arrivalLine || deposit ? (
                <>
                  {copy.arrivalLine ? <p>{copy.arrivalLine}</p> : null}
                  {deposit ? <p>{deposit}</p> : null}
                </>
              ) : undefined
            }
          />
          {env.DEMO_MODE ? (
            <p className="text-sm text-ink-muted">
              Demo: a real booking would email you the manage link. Here it&apos;s on this card, and
              the confirmation email is in this booking&apos;s{" "}
              <a href={links.emails} className="text-accent underline underline-offset-4">
                demo outbox
              </a>
              .
            </p>
          ) : null}
        </div>
        <aside aria-label="Cancellation policy" className="lg:col-span-4 lg:pt-20">
          <PolicyCard
            policyLine={copy.policyLine}
            windowHours={settings.window}
            phone={tenant.phone ? formatUsPhone(tenant.phone) : ""}
          />
        </aside>
      </main>
    </>
  );
}
