import type { Metadata } from "next";
import { asc } from "drizzle-orm";
import { connection } from "next/server";
import { BookingsFilters } from "@/components/dashboard/bookings-filters";
import { PageHeader } from "@/components/dashboard/page-header";
import { orSkeleton } from "@/components/dashboard/or-skeleton";
import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { Pager } from "@/components/dashboard/pager";
import { BookingStatusBadge, DepositBadge, bookingStatus } from "@/components/ui/badge";
import { Table, TableFrame, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { withTenant } from "@/lib/db";
import { staff } from "@/lib/db/schema";
import { BOOKING_STATUSES } from "@/lib/db/values";
import type { Access } from "@/lib/auth/require-role";
import { dashboardAccess } from "@/lib/dashboard/access";
import {
  bookingsPage,
  parseBookingFilter,
  todayIn,
  type BookingFilter,
} from "@/lib/dashboard/bookings";
import { ownStaff } from "@/lib/dashboard/calendar-load";
import { tenantFacts } from "@/lib/dashboard/queries";
import { formatCents } from "@/lib/money";
import { clockOf, dayOf, shortDateOf } from "@/lib/public/slot-format";
import { zoneName } from "@/lib/public/zone";

export const metadata: Metadata = { title: "Bookings" };

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// The bookings table (PRD F14.1, DESIGN.md section 7): filters in one row, a dense table with a
// sticky header, 25 a page read on the server. Every filter is in the address, so a filtered view
// can be bookmarked and the back button undoes a filter. Staff see their own bookings.
export default async function BookingsPage({ params, searchParams }: Props) {
  await connection();
  const { slug } = await params;
  const base = `/dashboard/${slug}/bookings`;
  const access = await dashboardAccess(slug, base);
  const query = await searchParams;
  return orSkeleton(
    Bookings({ access, base, query }),
    <PageSkeleton title="Bookings" label="Loading bookings" shape="table" />,
  );
}

async function Bookings({
  access,
  base,
  query,
}: {
  access: Access;
  base: string;
  query: Record<string, string | string[] | undefined>;
}) {
  const now = new Date();

  const { tenant, filter, list, people } = await withTenant(access.tenantId, async (tx) => {
    const tenant = await tenantFacts(tx, access.tenantId);
    const filter = parseBookingFilter(query, todayIn(tenant.timezone, now));
    const own = ownStaff(access);
    const list = await bookingsPage(tx, { filter, zone: tenant.timezone, onlyStaffId: own });
    const people =
      access.role === "owner"
        ? await tx
            .select({ id: staff.id, name: staff.displayName })
            .from(staff)
            .orderBy(asc(staff.sortOrder), asc(staff.displayName))
        : [];
    return { tenant, filter, list, people };
  });
  const zone = tenant.timezone;

  const thisYear = dayOf(now, zone).slice(0, 4);
  const dateLabel = (iso: string) => {
    const year = dayOf(iso, zone).slice(0, 4);
    return year === thisYear ? shortDateOf(iso, zone) : `${shortDateOf(iso, zone)}, ${year}`;
  };
  const href = (f: Partial<BookingFilter>) => {
    const all = { ...filter, ...f };
    const p = new URLSearchParams();
    // From is always written (empty means "any"), so paging keeps an emptied From.
    p.set("from", all.from ?? "");
    if (all.to) p.set("to", all.to);
    if (all.status) p.set("status", all.status);
    if (all.staffId) p.set("staff", all.staffId);
    if (all.q) p.set("q", all.q);
    if (all.page > 1) p.set("page", String(all.page));
    return `${base}?${p.toString()}`;
  };
  const filtered = Boolean(filter.to || filter.status || filter.staffId || filter.q);
  const page = { ...filter, page: list.page };

  return (
    <main id="main" className="flex min-w-0 flex-col">
      <PageHeader title="Bookings">
        <p className="text-sm text-ink-muted">
          {access.role === "owner" ? "" : "Your bookings. "}Times are in {zoneName(zone, now)}.
        </p>
      </PageHeader>

      <BookingsFilters
        action={base}
        filter={filter}
        statuses={BOOKING_STATUSES.map((v) => ({ value: v, label: bookingStatus[v].label }))}
        people={access.role === "owner" ? people : null}
        clearable={filtered || filter.from !== todayIn(zone, now)}
      />

      <div className="flex flex-col gap-4 px-4 py-6 md:px-8">
        <p className="num text-sm text-ink-muted" role="status">
          {list.total === 1 ? "1 booking" : `${list.total} bookings`}
          {filter.from
            ? `${filter.to ? "" : " from"} ${dateLabel(`${filter.from}T12:00:00Z`)}`
            : ""}
          {filter.to ? ` to ${dateLabel(`${filter.to}T12:00:00Z`)}` : ""}
          {list.pages > 1 ? `, page ${list.page} of ${list.pages}` : ""}
        </p>

        {list.rows.length === 0 ? (
          <p>
            {filtered ? "No bookings match these filters." : "No bookings in this range."}{" "}
            {filter.from ? (
              <a
                href={href({ from: null, page: 1 })}
                className="text-accent underline underline-offset-4"
              >
                Show earlier bookings too
              </a>
            ) : null}
          </p>
        ) : (
          <>
            {/* On a phone, a ruled list: a seven-column table would only scroll sideways. */}
            <ul aria-label="Bookings" className="flex flex-col border-y border-rule xl:hidden">
              {list.rows.map((b) => (
                <li
                  key={b.id}
                  className="flex flex-col gap-1 border-b border-rule py-3 last:border-b-0"
                >
                  <p className="num text-sm text-ink-muted">
                    {dateLabel(b.startIso)}, {clockOf(b.startIso, zone)} to{" "}
                    {clockOf(b.endIso, zone)}
                  </p>
                  <p className="flex flex-wrap items-center justify-between gap-2">
                    <a
                      href={`${base}/${b.id}`}
                      className="inline-flex min-h-12 items-center font-medium underline-offset-4 hover:underline focus-visible:focus-ring"
                    >
                      {b.client}
                    </a>
                    <BookingStatusBadge status={b.status} />
                  </p>
                  <p className="text-sm text-ink-muted">
                    {b.service}
                    {access.role === "owner" ? ` with ${b.staffName}` : ""}
                    {b.deposit === "none" ? "" : `, ${formatCents(b.depositCents)} deposit `}
                    {b.deposit === "none" ? null : <DepositBadge status={b.deposit} />}
                  </p>
                </li>
              ))}
            </ul>
            <TableFrame label="Bookings" className="hidden xl:block">
              <Table className="min-w-[880px]">
                <THead>
                  <tr>
                    <Th>Date</Th>
                    <Th>Time</Th>
                    <Th>Client</Th>
                    <Th>Service</Th>
                    {access.role === "owner" ? <Th>Staff</Th> : null}
                    <Th>Status</Th>
                    <Th>Deposit</Th>
                  </tr>
                </THead>
                <TBody>
                  {list.rows.map((b) => (
                    <Tr key={b.id}>
                      <Td className="whitespace-nowrap">{dateLabel(b.startIso)}</Td>
                      <Td className="whitespace-nowrap">
                        {clockOf(b.startIso, zone)} to {clockOf(b.endIso, zone)}
                      </Td>
                      <Td>
                        <a
                          href={`${base}/${b.id}`}
                          className="font-medium underline-offset-4 hover:underline focus-visible:focus-ring"
                        >
                          {b.client}
                        </a>
                        <span className="block text-xs text-ink-muted">{b.email}</span>
                      </Td>
                      <Td>{b.service}</Td>
                      {access.role === "owner" ? <Td>{b.staffName}</Td> : null}
                      <Td>
                        <BookingStatusBadge status={b.status} />
                      </Td>
                      <Td className="whitespace-nowrap">
                        {b.deposit === "none" ? (
                          <span className="text-ink-muted">No deposit</span>
                        ) : (
                          <>
                            <DepositBadge status={b.deposit} />{" "}
                            <span className="ml-1">{formatCents(b.depositCents)}</span>
                          </>
                        )}
                      </Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            </TableFrame>
          </>
        )}

        <Pager page={list.page} pages={list.pages} hrefFor={(n) => href({ ...page, page: n })} />
      </div>
    </main>
  );
}
