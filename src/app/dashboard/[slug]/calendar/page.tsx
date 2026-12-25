import type { Metadata } from "next";
import { connection } from "next/server";
import { CalendarView } from "@/components/dashboard/calendar-view";
import { PageHeader } from "@/components/dashboard/page-header";
import { orSkeleton } from "@/components/dashboard/or-skeleton";
import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { SegmentedLinks } from "@/components/dashboard/segmented-links";
import { StaffPicker } from "@/components/dashboard/staff-picker";
import { Icon } from "@/components/ui/icon";
import { ChevronLeft, ChevronRight } from "@/components/ui/icons";
import { withTenant } from "@/lib/db";
import type { Access } from "@/lib/auth/require-role";
import { dashboardAccess } from "@/lib/dashboard/access";
import { loadCalendar } from "@/lib/dashboard/calendar-load";
import { dayParam } from "@/lib/dashboard/day";
import { tenantFacts } from "@/lib/dashboard/queries";
import { addDays } from "@/lib/dates";

export const metadata: Metadata = { title: "Calendar" };

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const utcNoon = (d: string) => new Date(`${d}T12:00:00Z`);
const fmt = (o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...o });
const LONG = fmt({ weekday: "long", month: "long", day: "numeric" });
const MONTH_DAY = fmt({ month: "long", day: "numeric" });
const DAY = fmt({ day: "numeric" });
const YEAR = fmt({ year: "numeric" });

/** "December 21 to 27", "December 28 to January 3". */
function weekTitle(first: string, last: string): string {
  const sameMonth = first.slice(0, 7) === last.slice(0, 7);
  return `${MONTH_DAY.format(utcNoon(first))} to ${(sameMonth ? DAY : MONTH_DAY).format(utcNoon(last))}`;
}

// The calendar (PRD F13, DESIGN.md section 7): day by staff column or week by day, with the list
// view for the same bookings. Owners see everyone; staff see their own column.
export default async function CalendarPage({ params, searchParams }: Props) {
  await connection();
  const { slug } = await params;
  const base = `/dashboard/${slug}`;
  const access = await dashboardAccess(slug, `${base}/calendar`);
  const q = await searchParams;
  return orSkeleton(
    CalendarContent({ access, base, slug, q }),
    <PageSkeleton title="Calendar" label="Loading the calendar" shape="calendar" />,
  );
}

async function CalendarContent({
  access,
  base,
  slug,
  q,
}: {
  access: Access;
  base: string;
  slug: string;
  q: Record<string, string | string[] | undefined>;
}) {
  const kind = one(q.view) === "week" ? "week" : "day";
  const mode = one(q.as) === "list" ? "list" : "grid";
  const staffParam = one(q.staff);
  const booking = one(q.booking);
  const now = new Date();

  const { tenant, data } = await withTenant(access.tenantId, async (tx) => {
    const tenant = await tenantFacts(tx, access.tenantId);
    const date = dayParam(one(q.day), tenant.timezone, now);
    const data = await loadCalendar(tx, {
      access,
      tenant,
      date,
      kind,
      staffId:
        staffParam === "all" ? "all" : staffParam && UUID.test(staffParam) ? staffParam : null,
      now,
    });
    return { tenant, data };
  });

  const date = data.dates[0]!;
  const isCurrent = data.dates.includes(data.today);
  // The day the Day/Week switch keeps: today when it's in view, else the first day shown.
  const focus = kind === "day" ? date : isCurrent ? data.today : date;
  const href = (o: { day?: string; view?: string; as?: string; staff?: string | null }) => {
    const p = new URLSearchParams();
    const v = o.view ?? kind;
    const d = o.day ?? focus;
    if (d !== data.today) p.set("day", d);
    if (v !== "day") p.set("view", v);
    if ((o.as ?? mode) === "list") p.set("as", "list");
    // Owner only: keep the week's person while moving through weeks; "all" is a choice too.
    const kept = kind === "week" ? (data.staffFilter ?? "all") : null;
    const s = o.staff === undefined ? kept : o.staff;
    if (v === "week" && access.role === "owner" && s) p.set("staff", s);
    const str = p.toString();
    return `${base}/calendar${str ? `?${str}` : ""}`;
  };
  const step = kind === "day" ? 1 : 7;
  const last = data.dates.at(-1)!;
  const title = kind === "day" ? LONG.format(utcNoon(date)) : weekTitle(date, last);
  const label =
    kind === "day"
      ? `${title}, ${YEAR.format(utcNoon(date))}, by staff member`
      : `Week of ${title}, ${YEAR.format(utcNoon(date))}`;

  const navLink =
    "inline-flex size-12 items-center justify-center rounded-sm border border-border-input bg-paper-raised hover:bg-paper-sunk focus-visible:focus-ring md:size-10";
  const toolbar = (
    <>
      <div className="flex items-center gap-1">
        <a href={href({ day: addDays(date, -step) })} className={navLink}>
          <Icon icon={ChevronLeft} label={kind === "day" ? "Previous day" : "Previous week"} />
        </a>
        <a href={href({ day: addDays(date, step) })} className={navLink}>
          <Icon icon={ChevronRight} label={kind === "day" ? "Next day" : "Next week"} />
        </a>
        <a
          href={href({ day: data.today })}
          aria-current={isCurrent ? "date" : undefined}
          className="ml-1 inline-flex min-h-12 items-center rounded-sm border border-border-input bg-paper-raised px-3 text-sm hover:bg-paper-sunk focus-visible:focus-ring aria-[current=date]:text-ink-muted md:min-h-10"
        >
          Today
        </a>
      </div>
      <SegmentedLinks
        label="Calendar view"
        options={[
          { href: href({ view: "day" }), label: "Day", current: kind === "day" },
          { href: href({ view: "week" }), label: "Week", current: kind === "week" },
        ]}
      />
      <SegmentedLinks
        label="Show as"
        options={[
          { href: href({ as: "grid" }), label: "Calendar", current: mode === "grid" },
          { href: href({ as: "list" }), label: "List", current: mode === "list" },
        ]}
      />
      {kind === "week" && access.role === "owner" ? (
        <StaffPicker
          value={data.staffFilter ?? "all"}
          staff={data.staff}
          hrefFor={Object.fromEntries([
            ["all", href({ staff: "all" })],
            ...data.staff.map((s) => [s.id, href({ staff: s.id })]),
          ])}
        />
      ) : null}
    </>
  );

  return (
    <main id="main" className="flex flex-col lg:h-dvh">
      <PageHeader title={title} />
      <div className="flex h-[calc(100dvh-10rem)] min-h-[480px] flex-col lg:h-auto lg:min-h-0 lg:flex-1">
        <CalendarView
          slug={slug}
          base={base}
          view={data.view}
          mode={mode}
          label={label}
          memberRole={access.role}
          ownStaffId={access.role === "owner" ? null : access.staffId}
          services={data.services}
          staff={data.staff}
          today={data.today}
          nowMin={data.nowMin}
          nowMs={now.getTime()}
          windowHours={tenant.window}
          selectedId={booking && UUID.test(booking) ? booking : null}
          toolbar={toolbar}
        />
      </div>
    </main>
  );
}
