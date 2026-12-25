import type { Metadata } from "next";
import { connection } from "next/server";
import { BookingsChart } from "@/components/dashboard/bookings-chart";
import { PageHeader } from "@/components/dashboard/page-header";
import { orSkeleton } from "@/components/dashboard/or-skeleton";
import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { SegmentedLinks } from "@/components/dashboard/segmented-links";
import { StatFigure, StatRow } from "@/components/dashboard/stat-figure";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableFrame, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { withTenant } from "@/lib/db";
import type { Access } from "@/lib/auth/require-role";
import { dashboardAccess } from "@/lib/dashboard/access";
import { todayIn } from "@/lib/dashboard/bookings";
import { tenantFacts } from "@/lib/dashboard/queries";
import { formatCents } from "@/lib/money";
import { zoneName } from "@/lib/public/zone";
import { changeOf, formatRate } from "@/lib/stats/change";
import { PERIOD_KEYS, PERIOD_LABELS, periodFor, type PeriodKey } from "@/lib/stats/period";
import { periodStats, periodTotals, type Breakdown } from "@/lib/stats/queries";

export const metadata: Metadata = { title: "Stats" };

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const noon = (d: string) => new Date(`${d}T12:00:00Z`);
const SHORT = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "short",
  month: "short",
  day: "numeric",
});
const TICK = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const LONG = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "long",
  day: "numeric",
  year: "numeric",
});

function BreakdownTable({
  label,
  first,
  rows,
}: {
  label: string;
  first: string;
  rows: Breakdown[];
}) {
  return (
    <section aria-labelledby={`${label}-h`} className="flex min-w-0 flex-col gap-3">
      <h2 id={`${label}-h`} className="font-display text-xl">
        {label}
      </h2>
      {rows.length === 0 ? (
        <p className="text-sm text-ink-muted">No bookings in this period.</p>
      ) : (
        <TableFrame label={label}>
          <Table className="max-sm:[&_td]:px-2 max-sm:[&_th]:px-2">
            <THead>
              <tr>
                <Th>{first}</Th>
                <Th numeric>Bookings</Th>
                <Th numeric>Completed</Th>
                <Th numeric>Revenue</Th>
              </tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <Tr key={r.id}>
                  <Td>{r.name}</Td>
                  <Td numeric>{r.bookings}</Td>
                  <Td numeric>{r.completed}</Td>
                  <Td numeric>{formatCents(r.revenueCents)}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </TableFrame>
      )}
    </section>
  );
}

// Stats (PRD F15): five figures with their change against the period before, a "How these are
// counted" note, bookings per day, and revenue by service and by staff. Owner only.
export default async function StatsPage({ params, searchParams }: Props) {
  await connection();
  const { slug } = await params;
  const base = `/dashboard/${slug}/stats`;
  const access = await dashboardAccess(slug, base, "owner");
  const q = await searchParams;
  return orSkeleton(
    Figures({ access, base, q }),
    <PageSkeleton title="Stats" label="Loading stats" shape="stats" />,
  );
}

async function Figures({
  access,
  base,
  q,
}: {
  access: Access;
  base: string;
  q: Record<string, string | string[] | undefined>;
}) {
  const now = new Date();

  const { tenant, period, current, previous } = await withTenant(access.tenantId, async (tx) => {
    const tenant = await tenantFacts(tx, access.tenantId);
    const today = todayIn(tenant.timezone, now);
    const period = periodFor({ period: one(q.period), from: one(q.from), to: one(q.to) }, today);
    const zone = tenant.timezone;
    return {
      tenant,
      period: { ...period, today },
      current: await periodStats(tx, { zone, from: period.from, to: period.to }),
      previous: await periodTotals(tx, { zone, ...period.previous }),
    };
  });
  const t = current.totals;
  const p = previous;
  const against = period.previousLabel;
  const range =
    period.from === period.to
      ? LONG.format(noon(period.from))
      : `${SHORT.format(noon(period.from))} to ${SHORT.format(noon(period.to))}`;
  const hrefFor = (key: PeriodKey) => (key === "30d" ? base : `${base}?period=${key}`);

  return (
    <main id="main" className="flex min-w-0 flex-col">
      <PageHeader title="Stats">
        <p className="num text-sm text-ink-muted">
          {PERIOD_LABELS[period.key]}, {range}. Times are in {zoneName(tenant.timezone, now)}.
        </p>
      </PageHeader>

      <div className="flex flex-col gap-8 px-4 py-6 md:px-8">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <SegmentedLinks
              label="Period"
              className="max-sm:grid max-sm:grid-cols-2 max-sm:[&>a]:-mb-px max-sm:[&>a]:justify-center"
              options={PERIOD_KEYS.filter((k) => k !== "custom").map((k) => ({
                href: hrefFor(k),
                label: PERIOD_LABELS[k],
                current: period.key === k,
              }))}
            />
          </div>
          <form
            method="get"
            action={base}
            aria-label="Custom period"
            className="flex flex-wrap items-end gap-3"
          >
            <input type="hidden" name="period" value="custom" />
            <Input
              id="stats-from"
              name="from"
              type="date"
              label="From"
              defaultValue={period.key === "custom" ? period.from : ""}
              fieldClassName="w-[168px]"
            />
            <Input
              id="stats-to"
              name="to"
              type="date"
              label="To"
              defaultValue={period.key === "custom" ? period.to : ""}
              fieldClassName="w-[168px]"
            />
            <Button type="submit" variant="secondary">
              Show
            </Button>
          </form>
        </div>
        {period.note ? (
          <p role="status" className="border-l-3 border-warning bg-warning-wash px-4 py-3 text-sm">
            {period.note}
          </p>
        ) : null}

        <div className="flex flex-col gap-3">
          <StatRow columns={5}>
            <StatFigure
              label="Bookings"
              value={String(t.bookings)}
              change={changeOf(t.bookings, p.bookings, "count", against)}
            />
            <StatFigure
              label="Service revenue"
              value={formatCents(t.revenueCents)}
              change={changeOf(t.revenueCents, p.revenueCents, "money", against)}
            />
            <StatFigure
              label="Deposits collected"
              value={formatCents(t.depositsNetCents)}
              change={changeOf(t.depositsNetCents, p.depositsNetCents, "money", against)}
            />
            <StatFigure
              label="No-show rate"
              value={formatRate(t.noShowRate)}
              change={changeOf(t.noShowRate, p.noShowRate, "rate", against)}
            />
            <StatFigure
              label="Cancellations"
              value={String(t.cancellations)}
              change={changeOf(t.cancellations, p.cancellations, "count", against)}
            />
          </StatRow>
          <details className="max-w-prose text-sm">
            <summary className="inline-flex min-h-12 cursor-pointer items-center text-accent focus-visible:focus-ring md:min-h-10">
              How these are counted
            </summary>
            <ul className="flex list-disc flex-col gap-1 pb-2 pl-5 text-ink-muted">
              <li>
                Every figure counts appointments by their own date in the period, not the day they
                were booked.
              </li>
              <li>
                Bookings: confirmed, completed and no-show appointments. Canceled ones are counted
                on their own.
              </li>
              <li>
                Service revenue: the booked price of completed appointments. Deposits are part of
                it, not added to it.
              </li>
              <li>
                Deposits collected: deposits paid, including those kept after a no-show or late
                cancellation, minus those refunded.
              </li>
              <li>No-show rate: no-shows out of completed appointments plus no-shows.</li>
              <li>Cancellations: appointments canceled by the client or the business.</li>
              <li>Each change compares with {against}.</li>
            </ul>
          </details>
        </div>

        <BookingsChart
          caption="Bookings per day"
          today={period.today}
          days={current.perDay.map((d) => ({
            ...d,
            label: SHORT.format(noon(d.date)),
            tick: TICK.format(noon(d.date)),
          }))}
        />

        <div className="grid gap-8 lg:grid-cols-2 lg:gap-12">
          <BreakdownTable label="Revenue by service" first="Service" rows={current.byService} />
          <BreakdownTable label="Revenue by staff" first="Staff" rows={current.byStaff} />
        </div>
      </div>
    </main>
  );
}
