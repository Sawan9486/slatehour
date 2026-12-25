import type { Metadata } from "next";
import { connection } from "next/server";
import { CalendarView } from "@/components/dashboard/calendar-view";
import { PageHeader } from "@/components/dashboard/page-header";
import { orSkeleton } from "@/components/dashboard/or-skeleton";
import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { SegmentedLinks } from "@/components/dashboard/segmented-links";
import { Keep, keepTail } from "@/components/ui/keep";
import { withTenant } from "@/lib/db";
import type { Access } from "@/lib/auth/require-role";
import { dashboardAccess } from "@/lib/dashboard/access";
import { tenantFacts } from "@/lib/dashboard/queries";
import type { TodaySummary } from "@/lib/dashboard/summary";
import { loadToday } from "@/lib/dashboard/today";
import { longDateOf } from "@/lib/public/slot-format";

export const metadata: Metadata = { title: "Today" };

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Today (DESIGN.md section 7): three plain lines, then the day calendar. Staff see their own day.
// On a day the business is closed: one line saying so, and the next open day under its own date.
export default async function TodayPage({ params, searchParams }: Props) {
  await connection();
  const { slug } = await params;
  const base = `/dashboard/${slug}`;
  const access = await dashboardAccess(slug, base);
  const q = await searchParams;
  const mode = q.as === "list" ? "list" : "grid";
  const booking = typeof q.booking === "string" && UUID.test(q.booking) ? q.booking : null;
  const now = new Date();
  return orSkeleton(
    Today({ access, base, mode, booking, now, slug }),
    <PageSkeleton title="Today" label="Loading today" shape="calendar" />,
  );
}

async function Today({
  access,
  base,
  mode,
  booking,
  now,
  slug,
}: {
  access: Access;
  base: string;
  mode: "grid" | "list";
  booking: string | null;
  now: Date;
  slug: string;
}) {
  const { tenant, view } = await withTenant(access.tenantId, async (tx) => {
    const tenant = await tenantFacts(tx, access.tenantId);
    return { tenant, view: await loadToday(tx, { access, tenant, now }) };
  });
  const { data, summary, closed } = view;
  const title = longDateOf(now, tenant.timezone);
  const shown = longDateOf(`${view.shown}T12:00:00Z`, "UTC");

  return (
    <main id="main" className="flex flex-col lg:h-dvh">
      <PageHeader title={title}>
        {closed ? (
          <p className="text-base text-ink">
            Closed today. The next open day is <Keep>{shown}.</Keep>
          </p>
        ) : (
          <SummaryLines summary={summary} />
        )}
      </PageHeader>
      {closed ? (
        <section
          aria-labelledby="shown-day"
          className="flex flex-col gap-1 border-b border-rule px-4 py-4 md:px-8"
        >
          <h2 id="shown-day" className="font-display text-xl">
            {keepTail(shown)}
          </h2>
          <SummaryLines summary={summary} />
        </section>
      ) : null}
      <div className="flex h-[calc(100dvh-10rem)] min-h-[480px] flex-col lg:h-auto lg:min-h-0 lg:flex-1">
        <CalendarView
          slug={slug}
          base={base}
          view={data.view}
          mode={mode}
          label={closed ? `${shown}, by staff member` : `Today, ${title}, by staff member`}
          memberRole={access.role}
          ownStaffId={access.role === "owner" ? null : access.staffId}
          services={data.services}
          staff={data.staff}
          today={data.today}
          nowMin={data.nowMin}
          nowMs={now.getTime()}
          windowHours={tenant.window}
          selectedId={booking}
          toolbar={
            <>
              <SegmentedLinks
                label="Show as"
                options={[
                  { href: base, label: "Calendar", current: mode === "grid" },
                  { href: `${base}?as=list`, label: "List", current: mode === "list" },
                ]}
              />
              <a
                href={`${base}/calendar?view=week`}
                className="text-sm text-accent underline-offset-4 hover:underline focus-visible:focus-ring"
              >
                This week
              </a>
            </>
          }
        />
      </div>
    </main>
  );
}

function SummaryLines({ summary }: { summary: TodaySummary }) {
  return (
    <div className="num flex flex-col gap-1 text-base text-ink">
      <p>{summary.counts}</p>
      <p className="text-ink-muted">{summary.next}</p>
      <p className="text-ink-muted">{summary.people}</p>
    </div>
  );
}
