import { formatUsPhone } from "@/lib/phone";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import {
  BookingFacts,
  BookingHistory,
  type HistoryItem,
  type RecordFact,
} from "@/components/dashboard/booking-record";
import { BackLink } from "@/components/dashboard/back-link";
import { PageHeader } from "@/components/dashboard/page-header";
import { RecordActions } from "@/components/dashboard/record-actions";
import { withTenant } from "@/lib/db";
import { staff } from "@/lib/db/schema";
import { dashboardAccess } from "@/lib/dashboard/access";
import { bookingRecord } from "@/lib/dashboard/bookings";
import { ownStaff } from "@/lib/dashboard/calendar-load";
import { actorLabel, describeEvent, eventReference } from "@/lib/dashboard/history";
import { tenantFacts } from "@/lib/dashboard/queries";
import { formatCents } from "@/lib/money";
import { clockOf, longDateOf, shortDateOf } from "@/lib/public/slot-format";
import { zoneName } from "@/lib/public/zone";

export const metadata: Metadata = { title: "Booking" };

type Props = { params: Promise<{ slug: string; id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// One booking's full record (PRD F14.2) with its history (F25). Someone else's booking, another
// business's, or (for staff) a colleague's is a 404, like any foreign ID.
export default async function BookingRecordPage({ params }: Props) {
  await connection();
  const { slug, id } = await params;
  const base = `/dashboard/${slug}`;
  const access = await dashboardAccess(slug, `${base}/bookings/${id}`);
  if (!UUID.test(id)) notFound();
  const now = new Date();

  const found = await withTenant(access.tenantId, async (tx) => {
    const record = await bookingRecord(tx, { id, onlyStaffId: ownStaff(access) });
    if (!record) return null;
    const tenant = await tenantFacts(tx, access.tenantId);
    const people = await tx.select({ id: staff.id, name: staff.displayName }).from(staff);
    return { record, tenant, people };
  });
  if (!found) notFound();
  const { record: b, tenant, people } = found;
  const zone = tenant.timezone;

  const staffNames = Object.fromEntries(people.map((p) => [p.id, p.name]));
  const day = longDateOf(b.startIso, zone);
  const start = clockOf(b.startIso, zone);
  const stamp = (iso: string) => `${shortDateOf(iso, zone)}, ${clockOf(iso, zone)}`;
  const depositLabel = b.depositCents > 0 ? formatCents(b.depositCents) : null;

  const facts: RecordFact[] = [
    { label: "When", value: `${day}, ${start} to ${clockOf(b.endIso, zone)}` },
    { label: "Service", value: `${b.service}, ${formatCents(b.priceCents)}` },
    { label: "Staff", value: b.staffName },
    ...(b.bufferBeforeMin || b.bufferAfterMin
      ? [
          {
            label: "Buffers",
            value: [
              b.bufferBeforeMin ? `${b.bufferBeforeMin} min before` : null,
              b.bufferAfterMin ? `${b.bufferAfterMin} min after` : null,
            ]
              .filter(Boolean)
              .join(", "),
          },
        ]
      : []),
    {
      label: "Booked",
      value: `${stamp(b.createdAt)}, ${b.source === "public" ? "online" : "in the dashboard"}`,
    },
    ...(b.canceledAt
      ? [
          {
            label: "Canceled",
            value: `${stamp(b.canceledAt)}${b.canceledBy ? `, ${actorLabel(b.canceledBy).toLowerCase()}` : ""}`,
          },
        ]
      : []),
    ...(b.clientTimezone && b.clientTimezone !== zone
      ? [{ label: "Client's zone", value: zoneName(b.clientTimezone, new Date(b.startIso)) }]
      : []),
    ...(b.note ? [{ label: "Note", value: b.note }] : []),
  ];

  const ctx = { zone, staffNames, depositCents: b.depositCents };
  const items: HistoryItem[] = b.history.map((h, i) =>
    h.kind === "event"
      ? {
          id: `e${i}`,
          kind: "event",
          at: h.at,
          time: stamp(h.at),
          line: describeEvent(h.type, h.actor, h.data, ctx),
          by: actorLabel(h.actor),
          // Razorpay references help the owner match their Razorpay dashboard; staff don't need them.
          reference: access.role === "owner" ? eventReference(h.data) : null,
        }
      : {
          id: h.emailId,
          kind: "email",
          at: h.at,
          time: stamp(h.at),
          emailKind: h.emailKind,
          toName: h.toName,
          href: `${base}/outbox?email=${h.emailId}`,
        },
  );

  return (
    <main id="main" className="flex min-w-0 flex-col">
      <BackLink href={`${base}/bookings`}>All bookings</BackLink>
      <PageHeader title={`${b.client}, ${start}`}>
        <p className="num text-ink-muted">
          {day}, {b.service} with {b.staffName}
        </p>
      </PageHeader>
      <div className="grid gap-10 px-4 py-6 md:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <div className="flex flex-col gap-6">
          <BookingFacts
            client={b.client}
            clientHref={`${base}/clients/${b.clientId}`}
            contact={[b.email, ...(b.phone ? [formatUsPhone(b.phone)] : [])]}
            status={b.status}
            deposit={b.deposit}
            depositLabel={depositLabel}
            facts={facts}
          />
          <RecordActions
            slug={slug}
            booking={{
              id: b.id,
              status: b.status,
              startIso: b.startIso,
              deposit: b.deposit,
              depositLabel,
              client: b.client,
              service: b.service,
              dayLabel: day,
              startLabel: start,
            }}
            memberRole={access.role}
            nowMs={now.getTime()}
            windowHours={tenant.window}
          />
        </div>
        <BookingHistory items={items} />
      </div>
    </main>
  );
}
