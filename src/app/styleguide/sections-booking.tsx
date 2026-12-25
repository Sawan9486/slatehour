import { AppointmentCard } from "@/components/booking/appointment-card";
import { depositNote } from "@/lib/booking/deposit";
import { ChangeOrCancel } from "@/components/booking/change-or-cancel";
import { FindForm } from "@/components/booking/find-form";
import { sampleFind } from "./find-sample";
import { InvalidLink } from "@/components/booking/invalid-link";
import { PolicyCard } from "@/components/booking/policy-card";
import { Cover } from "@/components/booking/cover";
import { HoursTable } from "@/components/booking/hours-table";
import { Practitioners } from "@/components/booking/practitioners";
import { ServiceRow } from "@/components/booking/service-row";
import { ServiceSummary } from "@/components/booking/service-summary";
import { TenantHeader } from "@/components/booking/tenant-header";
import { VisitDetails } from "@/components/booking/visit-details";
import { VisitTypes } from "@/components/booking/visit-types";
import { openingHours } from "@/lib/public/hours";
import { JUNIPER, STONECROP } from "@/lib/seed/data";
import { tenantCopy } from "@/lib/tenancy/copy";
import { JuniperSprig, StackedStone } from "@/components/brand/marks";
import {
  appointmentFor,
  flows,
  hoursUntil,
  NO_OPEN_TIMES,
  serviceById,
  tenants,
  type TenantKey,
} from "@/lib/demo/fixtures";
import { formatCents } from "@/lib/money";
import { Section, Sub } from "./section";
import { CancelFormDemo, PayPanelDemo, RescheduleFormDemo, TimePickerDemo } from "./demos";
import { keepTail } from "@/components/ui/keep";

const DEPOSIT_LINE: Record<TenantKey, string> = {
  "juniper-row": "Color services take a deposit when you book. It comes off your bill.",
  stonecrop:
    "Deposits are refunded in full when you change or cancel 48 hours ahead. They are kept for late cancellations and no-shows.",
};

function TenantColumn({ tenant }: { tenant: TenantKey }) {
  const t = tenants[tenant];
  const flow = flows[tenant];
  const a = appointmentFor(tenant);
  const startsIn = hoursUntil(tenant, flow.insideWindow.date, flow.insideWindow.time);
  const common = {
    tenantName: t.name,
    dateLabel: a.dateLabel,
    timeLabel: a.timeLabel,
    zoneLabel: t.zoneLabel,
    serviceName: a.serviceName,
    staffName: a.staffName,
    address: t.address,
    depositCents: a.depositCents,
    holdUntil: a.holdUntil,
  };
  const Mark = tenant === "juniper-row" ? JuniperSprig : StackedStone;
  return (
    <div className={`${t.scopeClass} flex min-w-0 flex-col gap-10`}>
      <div className="flex items-center gap-3 border-b-3 border-accent pb-3">
        <Mark className="size-8 text-accent" />
        <p className="font-display text-xl">{keepTail(t.name)}</p>
      </div>

      <Sub title="Tenant home pieces">
        <TenantHomePieces tenant={tenant} />
      </Sub>

      <Sub title="Service rows">
        <div className="border-t border-rule">
          {flow.serviceRows.map(({ serviceId, state }) => {
            const s = serviceById(tenant, serviceId);
            return state === "unavailable" ? (
              <ServiceRow key={serviceId} {...s} unavailable={NO_OPEN_TIMES} />
            ) : (
              <ServiceRow
                key={serviceId}
                {...s}
                href="#booking"
                selected={state === "selected"}
                preview={state === "hover" ? "hover" : undefined}
              />
            );
          })}
        </div>
        <p className="mt-2 text-xs text-ink-muted">
          Top to bottom: {flow.serviceRows.map((r) => r.state).join(", ")}.
        </p>
      </Sub>

      <Sub title="Service summary">
        <ServiceSummary
          name={serviceById(tenant, flow.serviceRows[0]!.serviceId).name}
          durationMin={serviceById(tenant, flow.serviceRows[0]!.serviceId).durationMin}
          priceCents={serviceById(tenant, flow.serviceRows[0]!.serviceId).priceCents}
          changeHref="#booking"
        />
      </Sub>

      <Sub title="Staff, date and time">
        <TimePickerDemo tenant={tenant} />
      </Sub>

      <Sub title="Policy card">
        <div className="flex flex-col gap-4">
          <PolicyCard
            policyLine={t.policyLine}
            depositLine={DEPOSIT_LINE[tenant]}
            windowHours={t.windowHours}
            phone={t.phone}
          />
          <PolicyCard
            policyLine={t.policyLine}
            windowHours={t.windowHours}
            phone={t.phone}
            insideWindow={{ startsIn: `${startsIn} hours` }}
          />
        </div>
      </Sub>

      <Sub title="Appointment card">
        <div className="flex flex-col gap-8">
          <AppointmentCard state="confirmed" {...common} />
          <AppointmentCard
            state="confirmed"
            {...common}
            localTimeLabel="7:30 AM – 8:30 AM Pacific Time"
            notes={<p>{depositNote(a.depositCents, "paid")}</p>}
          />
          <AppointmentCard
            state="pending_payment"
            {...common}
            payAction={<PayPanelDemo amountLabel={formatCents(a.depositCents)} phase="idle" />}
          />
          <AppointmentCard
            state="pending_payment"
            {...common}
            payAction={
              <PayPanelDemo amountLabel={formatCents(a.depositCents)} phase="confirming" />
            }
          />
          <AppointmentCard
            state="pending_payment"
            {...common}
            payAction={<PayPanelDemo amountLabel={formatCents(a.depositCents)} phase="slow" />}
          />
          <AppointmentCard
            state="canceled"
            {...common}
            notes={<p>{depositNote(a.depositCents, "refund_due", "canceled")}</p>}
          />
        </div>
        <p className="mt-2 text-xs text-ink-muted">
          One booking through its states (the second card shows the client&apos;s own zone and the
          deposit line): confirmed; pending payment on the pay page, while the{" "}
          {formatCents(a.depositCents)} deposit is held; the same card after Checkout reports
          success (&ldquo;Confirming your payment…&rdquo;, polling every 2 seconds for up to 20) and
          when Razorpay is slow to confirm; and canceled with the deposit being refunded.
        </p>
      </Sub>
    </div>
  );
}

/** The pieces the booking homes are built from, with this tenant's own data. */
function TenantHomePieces({ tenant }: { tenant: TenantKey }) {
  const def = tenant === "juniper-row" ? JUNIPER : STONECROP;
  const copy = tenantCopy(def.slug, def.cancellationWindowHours);
  return (
    <div className="flex flex-col gap-8">
      <div className="border border-rule">
        <TenantHeader slug={def.slug} name={def.name} address={def.address} variant="flow" />
      </div>
      {tenant === "juniper-row" ? (
        <div className="flex flex-col gap-2">
          <Cover slug={def.slug} src={null} alt="" />
          <p className="text-xs text-ink-muted">
            Cover without a photo: the tenant wash, quarter-hour rules and the mark.
          </p>
        </div>
      ) : (
        <VisitTypes
          items={def.services.slice(0, 3).map((s) => ({
            id: s.key,
            name: s.name,
            description: s.description,
            durationMin: s.durationMin,
            priceCents: s.priceCents,
            depositCents: s.depositCents,
            href: "#booking",
          }))}
        />
      )}
      <HoursTable days={openingHours(copy.openingHours ?? [])} />
      <VisitDetails
        address={def.address}
        phone={def.phone}
        accessHeading={copy.accessHeading}
        accessLine={copy.accessLine}
      />
      <Practitioners
        heading="Monogram tiles"
        id={`practitioners-${tenant}`}
        staff={def.staff.slice(0, 2).map((s) => ({
          id: s.key,
          name: s.displayName,
          credentials: s.credentials,
          bio: s.bio,
          initials: s.initials,
        }))}
      />
    </div>
  );
}

export function BookingSection() {
  return (
    <Section
      id="booking"
      note="The same components twice. The only difference between the columns is --tenant-accent and --tenant-wash set on the wrapper. Times are a fixed sample for Thursday, May 14, 2026. Arrow keys move through staff, days and times; each group is one tab stop."
    >
      <div className="grid gap-16 xl:grid-cols-2 xl:gap-12">
        <TenantColumn tenant="juniper-row" />
        <TenantColumn tenant="stonecrop" />
      </div>
      <ManagePieces />
    </Section>
  );
}

/** The manage link's pieces, in Juniper Row's branding. */
function ManagePieces() {
  const copy = tenantCopy("juniper-row", JUNIPER.cancellationWindowHours);
  return (
    <div
      className={`${tenants["juniper-row"].scopeClass} mt-16 grid gap-12 border-t border-rule pt-8 xl:grid-cols-2`}
    >
      <Sub title="Change or cancel: open">
        <ChangeOrCancel
          id="sg-change-open"
          managePath="#booking"
          state={{ kind: "open", untilLabel: "Wed, May 13, 10:30 AM" }}
        />
      </Sub>
      <Sub title="Change or cancel: inside the window">
        <ChangeOrCancel
          id="sg-change-call"
          managePath="#booking"
          state={{
            kind: "call",
            policyLine: copy.policyLine,
            phone: JUNIPER.phone,
            phoneLabel: "(512) 555-0147",
          }}
        />
      </Sub>
      <Sub title="Change or cancel: canceled">
        <ChangeOrCancel
          id="sg-change-canceled"
          managePath="#booking"
          state={{ kind: "canceled", bookAgainHref: "#booking" }}
        />
      </Sub>
      <Sub title="Invalid link">
        <InvalidLink slug="juniper-row" name="Juniper Row Salon" phone={JUNIPER.phone} />
      </Sub>
      <Sub title="Find my booking: the form, and the one answer">
        <div className="flex flex-col gap-8">
          <FindForm action={sampleFind} demo />
          <FindForm action={sampleFind} demo preview={{ answer: "sent", attempt: 1 }} />
        </div>
      </Sub>
      <Sub title="Cancel confirm (submit shows the too-late answer)">
        <CancelFormDemo />
      </Sub>
      <Sub title="Reschedule confirm (submit shows the just-booked answer)">
        <RescheduleFormDemo />
      </Sub>
    </div>
  );
}
