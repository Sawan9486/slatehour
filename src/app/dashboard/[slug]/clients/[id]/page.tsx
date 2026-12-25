import { formatUsPhone } from "@/lib/phone";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { BackLink } from "@/components/dashboard/back-link";
import { PageHeader } from "@/components/dashboard/page-header";
import { BookingStatusBadge } from "@/components/ui/badge";
import { Table, TableFrame, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { withTenant } from "@/lib/db";
import { dashboardAccess } from "@/lib/dashboard/access";
import { ownStaff } from "@/lib/dashboard/calendar-load";
import { clientRecord } from "@/lib/dashboard/clients";
import { tenantFacts } from "@/lib/dashboard/queries";
import { formatCents } from "@/lib/money";
import { clockOf, dayOf, shortDateOf } from "@/lib/public/slot-format";

export const metadata: Metadata = { title: "Client" };

type Props = { params: Promise<{ slug: string; id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONTH_YEAR = (zone: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: zone, month: "long", year: "numeric" });

// A client's record (PRD F14.3): contact, a one-line summary and every booking, newest first,
// each linking to its record. Staff see a client only if they have booked with them, and only
// their own bookings; anything else is a 404, like any foreign ID.
export default async function ClientRecordPage({ params }: Props) {
  await connection();
  const { slug, id } = await params;
  const base = `/dashboard/${slug}`;
  const access = await dashboardAccess(slug, `${base}/clients/${id}`);
  if (!UUID.test(id)) notFound();
  const now = new Date();

  const found = await withTenant(access.tenantId, async (tx) => {
    const client = await clientRecord(tx, { id, onlyStaffId: ownStaff(access) });
    if (!client) return null;
    return { client, tenant: await tenantFacts(tx, access.tenantId) };
  });
  if (!found) notFound();
  const { client: c, tenant } = found;
  const zone = tenant.timezone;

  const thisYear = dayOf(now, zone).slice(0, 4);
  const dateLabel = (iso: string) => {
    const year = dayOf(iso, zone).slice(0, 4);
    return year === thisYear ? shortDateOf(iso, zone) : `${shortDateOf(iso, zone)}, ${year}`;
  };
  const upcoming = c.bookings.filter(
    (b) =>
      new Date(b.startIso) > now && (b.status === "confirmed" || b.status === "pending_payment"),
  );
  const next = upcoming.at(-1);
  // Short sentences: the dates have commas of their own.
  const summary = [
    `Client since ${MONTH_YEAR(zone).format(new Date(c.sinceIso))}.`,
    `${c.visits === 1 ? "1 visit" : `${c.visits} visits`}${c.lastVisitIso ? `, the last on ${dateLabel(c.lastVisitIso)}` : ""}.`,
    ...(c.noShows ? [c.noShows === 1 ? "1 no-show." : `${c.noShows} no-shows.`] : []),
  ].join(" ");

  return (
    <main id="main" className="flex min-w-0 flex-col">
      <BackLink href={`${base}/clients`}>All clients</BackLink>
      <PageHeader title={c.name}>
        <p className="num text-ink-muted">{summary}</p>
      </PageHeader>

      <div className="grid gap-10 px-4 py-6 md:px-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-16">
        <section aria-labelledby="client-contact" className="flex flex-col gap-3">
          <h2 id="client-contact" className="text-md font-medium">
            Contact
          </h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 text-sm">
            <dt className="border-b border-rule py-2 text-ink-muted">Email</dt>
            <dd className="min-w-0 border-b border-rule py-2 break-words">{c.email}</dd>
            <dt className="border-b border-rule py-2 text-ink-muted">Phone</dt>
            <dd className="num border-b border-rule py-2">
              {c.phone ? (
                formatUsPhone(c.phone)
              ) : (
                <span className="text-ink-muted">None given</span>
              )}
            </dd>
            {next ? (
              <>
                <dt className="border-b border-rule py-2 text-ink-muted">Next</dt>
                <dd className="num border-b border-rule py-2">
                  <a
                    href={`${base}/bookings/${next.id}`}
                    className="text-accent underline-offset-4 hover:underline focus-visible:focus-ring"
                  >
                    {dateLabel(next.startIso)}, {clockOf(next.startIso, zone)}
                  </a>
                  , {next.service}
                </dd>
              </>
            ) : null}
            {c.notes ? (
              <>
                <dt className="border-b border-rule py-2 text-ink-muted">Notes</dt>
                <dd className="border-b border-rule py-2 break-words">{c.notes}</dd>
              </>
            ) : null}
          </dl>
        </section>

        <section aria-labelledby="client-bookings" className="flex min-w-0 flex-col gap-3">
          <h2 id="client-bookings" className="text-md font-medium">
            Bookings
          </h2>
          {c.bookings.length === 0 ? (
            <p className="text-sm text-ink-muted">No bookings.</p>
          ) : (
            <>
              <ul
                aria-label="Bookings, newest first"
                className="flex flex-col border-y border-rule md:hidden"
              >
                {c.bookings.map((b) => (
                  <li
                    key={b.id}
                    className="flex flex-col gap-1 border-b border-rule py-3 last:border-b-0"
                  >
                    <p className="flex flex-wrap items-center justify-between gap-2">
                      <a
                        href={`${base}/bookings/${b.id}`}
                        className="num inline-flex min-h-12 items-center font-medium underline-offset-4 hover:underline focus-visible:focus-ring"
                      >
                        {dateLabel(b.startIso)}, {clockOf(b.startIso, zone)}
                      </a>
                      <BookingStatusBadge status={b.status} />
                    </p>
                    <p className="text-sm text-ink-muted">
                      {b.service} with {b.staffName}, {formatCents(b.priceCents)}
                    </p>
                  </li>
                ))}
              </ul>
              <TableFrame label="Bookings, newest first" className="hidden md:block">
                <Table className="min-w-[640px]">
                  <THead>
                    <tr>
                      <Th>Date</Th>
                      <Th>Service</Th>
                      <Th>Staff</Th>
                      <Th>Status</Th>
                      <Th numeric>Price</Th>
                    </tr>
                  </THead>
                  <TBody>
                    {c.bookings.map((b) => (
                      <Tr key={b.id}>
                        <Td className="whitespace-nowrap">
                          <a
                            href={`${base}/bookings/${b.id}`}
                            className="font-medium underline-offset-4 hover:underline focus-visible:focus-ring"
                          >
                            {dateLabel(b.startIso)}, {clockOf(b.startIso, zone)}
                          </a>
                        </Td>
                        <Td>{b.service}</Td>
                        <Td>{b.staffName}</Td>
                        <Td>
                          <BookingStatusBadge status={b.status} />
                        </Td>
                        <Td numeric>{formatCents(b.priceCents)}</Td>
                      </Tr>
                    ))}
                  </TBody>
                </Table>
              </TableFrame>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
