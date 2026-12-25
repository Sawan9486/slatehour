import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { AppointmentCard } from "@/components/booking/appointment-card";
import { PayPanel } from "@/components/booking/pay-panel";
import { PolicyCard } from "@/components/booking/policy-card";
import { addressLine, TenantHeader } from "@/components/booking/tenant-header";
import { Keep } from "@/components/ui/keep";
import { buttonClasses } from "@/components/ui/button";
import { env } from "@/env";
import { REFUND_TIME } from "@/lib/booking/deposit";
import { hashManageToken } from "@/lib/booking/tokens";
import { withTenant } from "@/lib/db";
import { tenants } from "@/lib/db/schema";
import { formatCents } from "@/lib/money";
import { formatUsPhone } from "@/lib/phone";
import { TOKEN_SHAPE } from "@/lib/public/booking-view";
import { confirmCookie, payCookie } from "@/lib/public/confirm-cookie";
import { payView } from "@/lib/public/pay-view";
import { clockOf, longDateOf } from "@/lib/public/slot-format";
import { zoneLabel, zoneName } from "@/lib/public/zone";
import { tenantCopy } from "@/lib/tenancy/copy";
import { getTenantBySlug } from "@/lib/tenancy/resolve-tenant";
import { eq } from "drizzle-orm";
import { bookingStatus, reportPaymentAction, startPayment } from "./actions";

type Props = { params: Promise<{ slug: string; bookingId: string }> };

export const metadata: Metadata = { title: "Pay deposit", referrer: "no-referrer" };

// The pay page (PRD F9.2 to F9.4, F9.7 to F9.9; DESIGN.md section 7). Shown to the browser that
// booked: the details action left the manage token in a cookie scoped to this path.
export default async function PayPage({ params }: Props) {
  const { slug, bookingId } = await params;
  const tenant = await getTenantBySlug(slug);
  if (!tenant || !z.uuid().safeParse(bookingId).success) notFound();
  const token = (await cookies()).get(payCookie(tenant.slug, bookingId).name)?.value;
  const pepper = env.TOKEN_PEPPER;
  const now = new Date();

  const found =
    token && pepper && TOKEN_SHAPE.test(token)
      ? await withTenant(tenant.id, async (tx) => {
          const view = await payView(tx, {
            tenantId: tenant.id,
            tokenHash: hashManageToken(token, pepper),
            bookingId,
            now,
          });
          const [settings] = await tx
            .select({ window: tenants.cancellationWindowHours, timezone: tenants.timezone })
            .from(tenants)
            .where(eq(tenants.id, tenant.id));
          return view && settings ? { view, settings } : null;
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
  if (!found) {
    return (
      <>
        {header}
        <main className="mx-auto flex max-w-flow flex-col gap-4 px-4 py-12">
          <h1 className="font-display text-2xl">
            This payment page <Keep>has closed</Keep>
          </h1>
          <p>
            For privacy, it opens only in the browser you booked from, for two hours after booking.
            If you paid, your booking isn&apos;t affected.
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

  const { view, settings } = found;
  const { booking } = view;
  const zone = settings.timezone;
  const confirmedHref = confirmCookie(tenant.slug, bookingId).path;
  if (view.state === "confirmed") redirect(confirmedHref);

  const copy = tenantCopy(tenant.slug, settings.window);
  const local = booking.clientTimezone;
  const amount = formatCents(booking.depositCents);
  const card = (state: "pending_payment" | "canceled") => (
    <AppointmentCard
      state={state}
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
      depositCents={booking.depositCents}
      holdUntil={view.holdExpiresAt ? clockOf(view.holdExpiresAt, zone) : undefined}
      links={{
        calendar: "#",
        manage: null,
        emails: "#",
        bookAgain: `/b/${tenant.slug}`,
      }}
      payAction={
        state === "pending_payment" ? (
          <PayPanel
            amountLabel={amount}
            confirmedHref={confirmedHref}
            start={startPayment.bind(null, tenant.slug, bookingId)}
            report={reportPaymentAction.bind(null, tenant.slug, bookingId)}
            status={bookingStatus.bind(null, tenant.slug, bookingId)}
          />
        ) : undefined
      }
    />
  );

  if (view.state === "pay") {
    return (
      <>
        {header}
        <main className="mx-auto grid w-full max-w-home gap-8 px-4 py-8 md:py-12 lg:grid-cols-12 lg:gap-x-12">
          <div className="flex flex-col gap-8 lg:col-span-8">
            <div className="flex flex-col gap-2">
              <h1 className="font-display text-2xl">
                <Keep>Pay the deposit</Keep> <Keep>to book</Keep>
              </h1>
              <p className="text-ink-muted">
                Your time is held while you pay. The rest of the price is paid at the visit.
              </p>
            </div>
            {card("pending_payment")}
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

  // Refunded (F9.7) or the hold ran out.
  const refunded = view.state === "refunded_taken" || view.state === "refunded_canceled";
  const heading =
    view.state === "refunded_taken" ? (
      <>
        That time was taken <Keep>while you were paying</Keep>
      </>
    ) : view.state === "refunded_canceled" ? (
      <>
        This booking <Keep>was canceled</Keep>
      </>
    ) : (
      <>
        Your hold on this <Keep>time ran out</Keep>
      </>
    );
  const sentence =
    view.state === "refunded_taken"
      ? `Someone else booked it before your payment reached us, so we've refunded your ${amount} deposit in full.`
      : view.state === "refunded_canceled"
        ? `It was canceled before your payment reached us, so we've refunded your ${amount} deposit in full.`
        : "We held it for 30 minutes and no payment came through, so it's free for others again. Nothing was charged.";

  return (
    <>
      {header}
      <main className="mx-auto flex w-full max-w-flow flex-col gap-8 px-4 py-8 md:py-12">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-2xl">{heading}</h1>
          <p>{sentence}</p>
          {refunded ? (
            <p className="text-sm text-ink-muted">The refund reaches your card in {REFUND_TIME}.</p>
          ) : null}
        </div>
        {view.alternatives.length > 0 ? (
          <section aria-labelledby="alternatives-title" className="flex flex-col gap-3">
            <h2 id="alternatives-title" className="text-base font-medium">
              Nearest open times for {booking.serviceName}
            </h2>
            <ul className="flex flex-col gap-2">
              {view.alternatives.map((a) => (
                <li key={`${a.start}-${a.staffId}`}>
                  <a
                    href={`/b/${tenant.slug}/details?${new URLSearchParams({
                      serviceId: booking.serviceId,
                      staffId: a.staffId,
                      start: a.start,
                    })}`}
                    className="num focus-visible:focus-ring flex min-h-12 items-center gap-3 rounded-sm border border-border-input bg-paper-raised px-4 text-base hover:border-ink"
                  >
                    <span>
                      {longDateOf(a.start, zone)}, {clockOf(a.start, zone)}
                    </span>
                    <span className="text-ink-muted">with {a.staffName}</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <a href={`/b/${tenant.slug}`} className={buttonClasses("secondary", "md", "self-start")}>
          Book another time
        </a>
      </main>
    </>
  );
}
