import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppointmentCard } from "@/components/booking/appointment-card";
import { ChangeOrCancel, type ChangeState } from "@/components/booking/change-or-cancel";
import { InvalidLinkPage } from "@/components/booking/invalid-link";
import { PolicyCard } from "@/components/booking/policy-card";
import { addressLine, TenantHeader } from "@/components/booking/tenant-header";
import { env } from "@/env";
import { depositNote } from "@/lib/booking/deposit";
import { OUTBOX_COPY_TOKEN } from "@/lib/email/booking-emails";
import { selfService } from "@/lib/booking/policy";
import { formatUsPhone } from "@/lib/phone";
import { bookingLinks } from "@/lib/public/booking-links";
import { loadManage } from "@/lib/public/manage";
import { clockOf, longDateOf, shortDateOf } from "@/lib/public/slot-format";
import { zoneLabel, zoneName } from "@/lib/public/zone";
import { tenantCopy } from "@/lib/tenancy/copy";
import { getTenantBySlug } from "@/lib/tenancy/resolve-tenant";

type Props = {
  params: Promise<{ slug: string; token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// The URL is the key: keep it out of Referer headers and search engines.
export const metadata: Metadata = {
  title: "Your appointment",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

const DONE: Record<string, string> = {
  moved: "Your appointment has moved. The updated details are in this booking's emails.",
  canceled: "Your appointment is canceled. The time is free again.",
};

// The manage page (PRD F8.2, F8.3).
export default async function ManagePage({ params, searchParams }: Props) {
  const { slug, token } = await params;
  const tenant = await getTenantBySlug(slug);
  if (!tenant) notFound();
  const now = new Date();
  const data = await loadManage(tenant.id, token, now);
  const header = (
    <TenantHeader
      slug={tenant.slug}
      name={tenant.name}
      address={tenant.address}
      logoUrl={tenant.logoUrl}
      variant="flow"
    />
  );
  if (!data) {
    return (
      <>
        {header}
        <InvalidLinkPage
          slug={tenant.slug}
          name={tenant.name}
          phone={tenant.phone}
          outboxCopy={token === OUTBOX_COPY_TOKEN}
        />
      </>
    );
  }

  const { booking, timezone: zone, windowHours } = data;
  const copy = tenantCopy(tenant.slug, windowHours);
  const links = bookingLinks(tenant.slug, token);
  const policy = selfService(booking, windowHours, now);
  const done = (await searchParams).done;
  const notice = typeof done === "string" ? DONE[done] : undefined;
  const deposit = depositNote(booking.depositCents, booking.depositStatus, booking.status);
  const local = booking.clientTimezone;
  const phone = tenant.phone ? formatUsPhone(tenant.phone) : "";
  const change: ChangeState = policy.allowed
    ? {
        kind: "open",
        untilLabel: `${shortDateOf(policy.until, zone)}, ${clockOf(policy.until, zone)}`,
      }
    : policy.reason === "past"
      ? { kind: "past" }
      : policy.reason === "canceled"
        ? { kind: "canceled", bookAgainHref: links.bookAgain }
        : { kind: "call", policyLine: copy.policyLine, phone: tenant.phone, phoneLabel: phone };

  return (
    <>
      {header}
      <main className="mx-auto grid w-full max-w-home gap-8 px-4 py-8 md:py-12 lg:grid-cols-12 lg:gap-x-12">
        <div className="flex flex-col gap-8 lg:col-span-8">
          <h1 className="font-display text-2xl">Your appointment</h1>
          {notice ? (
            <p role="status" className="border-l-3 border-success bg-success-wash px-4 py-3">
              {notice}
            </p>
          ) : null}
          <AppointmentCard
            state={booking.status === "canceled" ? "canceled" : "confirmed"}
            tenantName={tenant.name}
            dateLabel={longDateOf(booking.startAt, zone)}
            timeLabel={`${clockOf(booking.startAt, zone)} – ${clockOf(booking.endAt, zone)}`}
            zoneLabel={zoneLabel(zone, tenant.address.city)}
            localTimeLabel={
              local && local !== zone
                ? `${clockOf(booking.startAt, local)} – ${clockOf(booking.endAt, local)} ${zoneName(local)}`
                : undefined
            }
            serviceName={booking.serviceName}
            staffName={booking.staffName}
            address={addressLine(tenant.address)}
            links={{ ...links, manage: null }}
            notes={deposit ? <p>{deposit}</p> : undefined}
          />

          <ChangeOrCancel state={change} managePath={links.manage} />
          {env.DEMO_MODE ? (
            <p className="text-sm text-ink-muted">
              Demo: this page is what the manage link in the confirmation email opens. The emails
              for this booking are in its{" "}
              <a href={links.emails} className="text-accent underline underline-offset-4">
                demo outbox
              </a>
              .
            </p>
          ) : null}
        </div>
        {change.kind === "call" ? null : (
          // Outside the window the policy and phone number are already the main content.
          <aside aria-label="Cancellation policy" className="lg:col-span-4 lg:pt-20">
            <PolicyCard policyLine={copy.policyLine} windowHours={windowHours} phone={phone} />
          </aside>
        )}
      </main>
    </>
  );
}
