import { BookingPanelBody } from "@/components/dashboard/booking-panel-body";
import {
  BookingFacts,
  BookingHistory,
  type HistoryItem,
} from "@/components/dashboard/booking-record";
import { BookingsFilters } from "@/components/dashboard/bookings-filters";
import { BookingsChart } from "@/components/dashboard/bookings-chart";
import { CalendarGrid } from "@/components/dashboard/calendar-grid";
import {
  DayCalendar,
  viewFromColumns,
  type StaffColumn,
} from "@/components/dashboard/day-calendar";
import { SegmentedLinks } from "@/components/dashboard/segmented-links";
import { PageHeader } from "@/components/dashboard/page-header";
import { Pager } from "@/components/dashboard/pager";
import { PlanFull } from "@/components/dashboard/plan-full";
import { ServiceForm } from "@/components/dashboard/service-form";
import { EMPTY_SERVICE } from "@/components/dashboard/service-values";
import { InvoiceList } from "@/components/dashboard/invoice-list";
import { CancelPlan, ChangePlan } from "@/components/dashboard/plan-actions";
import { PlanStatus } from "@/components/dashboard/plan-status";
import { AccentField } from "@/components/dashboard/accent-field";
import { ImageUpload } from "@/components/dashboard/image-upload";
import { IMAGE_RULES } from "@/lib/uploads/image";
import { baseTokens } from "./tokens.server";
import { RateCard } from "@/components/dashboard/rate-card";
import { SubscribeButton } from "@/components/dashboard/subscribe-button";
import { formatMinor, LIST_PRICE_USD_CENTS } from "@/lib/billing/config";
import { PLAN_FEATURES, replaceLine, testBillLine } from "@/lib/billing/copy";
import { PLAN_LIMITS } from "@/lib/dashboard/plans";
import { StaffForm } from "@/components/dashboard/staff-form";
import { TimeOffPanel } from "@/components/dashboard/time-off-panel";
import { WeekEditor } from "@/components/dashboard/week-editor";
import { MoreFooter, Rail } from "@/components/dashboard/shell";
import { BottomTabs } from "@/components/dashboard/shell-nav";
import { SidePanelSurface } from "@/components/dashboard/side-panel";
import { StatFigure, StatRow } from "@/components/dashboard/stat-figure";
import {
  Badge,
  BookingStatusBadge,
  bookingStatus,
  DepositBadge,
  depositStatus,
  type BookingStatus,
  type DepositStatus,
} from "@/components/ui/badge";
import { formatClock } from "@/lib/clock";
import { assignLanes, mondayOf, union, type CalView } from "@/lib/dashboard/calendar";
import { addDays } from "@/lib/dates";
import { actorLabel, describeEvent } from "@/lib/dashboard/history";
import { formatCents } from "@/lib/money";
import {
  bookingById,
  bookings,
  calendarDay,
  clients,
  dateLabel,
  endTime,
  HOLDS_TIME,
  isoWeekday,
  serviceById,
  services,
  staff,
  staffById,
  tableBookingIds,
  tableSelectedId,
  timeOff,
} from "@/lib/demo/fixtures";
import { EmptyState } from "@/components/ui/empty-state";
import {
  EmptyRow,
  SkeletonRows,
  Table,
  TableFrame,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/ui/table";
import { Section, Sub } from "./section";
import { NewBookingDemo, SidePanelDemo } from "./demos";

// Everything below comes from the fixtures, which tests/unit/demo-fixtures.test.ts checks
// against the DEMO_DATA rules: one consistent day, "now" 11:20 AM on Tuesday, May 12.

const ROWS = tableBookingIds.map(bookingById);

/** Fails as an accent on the page color, so the field shows its message. */
const TOO_LIGHT = baseTokens.chart!;

function columnsFor(date: string): StaffColumn[] {
  return calendarDay.staffIds.map((id) => {
    const person = staffById(calendarDay.tenant, id);
    const weekday = isoWeekday(date);
    const hours = person.hours[weekday];
    const brk = person.breaks[weekday];
    return {
      id,
      name: person.name,
      working: hours ? [hours] : [],
      breaks: brk ? [{ ...brk, label: "Lunch" }] : [],
      timeOff: timeOff
        .filter((t) => t.tenant === calendarDay.tenant && t.staffId === id && t.date === date)
        .map(({ start, end, label }) => ({ start, end, label })),
      bookings: bookings
        .filter(
          (b) =>
            b.tenant === calendarDay.tenant &&
            b.staffId === id &&
            b.date === date &&
            HOLDS_TIME.includes(b.status),
        )
        .map((b) => {
          const service = serviceById(b.tenant, b.serviceId);
          return {
            id: b.id,
            start: b.start,
            end: endTime(b),
            client: b.client,
            service: service.name,
            status: b.status,
            bufferBeforeMin: service.bufferBeforeMin || undefined,
            bufferAfterMin: service.bufferAfterMin || undefined,
          };
        }),
    };
  });
}

const COLUMNS = columnsFor(calendarDay.date);

const JR_STAFF = staff["juniper-row"].filter((p) => calendarDay.staffIds.includes(p.id));
const DEMO_STAFF = JR_STAFF.map((p) => ({ id: p.id, name: p.name }));
const DEMO_SERVICES = services["juniper-row"]
  .map((sv) => ({
    id: sv.id,
    name: sv.name,
    detail: `${sv.durationMin} min, ${formatCents(sv.priceCents)}`,
    staffIds: JR_STAFF.filter((p) => p.serviceIds.includes(sv.id)).map((p) => p.id),
  }))
  .filter((sv) => sv.staffIds.length > 0);

/** Two sample weeks for the bookings chart: Sundays and Mondays closed, Saturdays busiest. */
const CHART_DAYS = [0, 14, 12, 15, 13, 19, 0, 0, 13, 16, 11, 14, 21, 0].map((bookings, i) => {
  const date = `2026-05-${String(3 + i).padStart(2, "0")}`;
  const at = new Date(`${date}T12:00:00Z`);
  return {
    date,
    bookings,
    label: at.toLocaleDateString("en-US", {
      timeZone: "UTC",
      weekday: "short",
      month: "short",
      day: "numeric",
    }),
    tick: at.toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" }),
  };
});

/** Tuesday to Saturday, a split Saturday: the week editor specimen. */
const WEEK_HOURS = [
  ...[2, 3, 4, 5].map((weekday) => ({ weekday, start: "10:00", end: "18:00", label: "" })),
  { weekday: 6, start: "09:00", end: "12:00", label: "" },
  { weekday: 6, start: "13:00", end: "16:00", label: "" },
];

const utcNoon = (d: string) => new Date(`${d}T12:00:00Z`);
const SHORT_WEEKDAY = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short" });

/** A week from the fixtures: Monday to Sunday around the fixture day, both stylists together. */
const WEEK: CalView = (() => {
  const monday = mondayOf(calendarDay.date);
  return {
    kind: "week",
    startMin: 9 * 60,
    endMin: 19 * 60,
    nowMin: 11 * 60 + 20,
    nowLabel: "11:20 AM",
    legend: JR_STAFF.map((p, i) => ({ id: p.id, name: p.name, color: i % 5 })),
    columns: Array.from({ length: 7 }, (_, i) => {
      const date = addDays(monday, i);
      const day = viewFromColumns({
        dayLabel: dateLabel(date, "long"),
        startHour: 9,
        endHour: 19,
        columns: columnsFor(date),
      });
      const list = assignLanes(day.columns.flatMap((c) => c.bookings));
      return {
        id: date,
        name: dateLabel(date),
        weekday: SHORT_WEEKDAY.format(utcNoon(date)),
        dayOfMonth: String(Number(date.slice(8, 10))),
        date,
        isToday: date === calendarDay.date,
        staffId: null,
        staffColor: null,
        working: union(day.columns.flatMap((c) => c.working)),
        breaks: [],
        timeOff: [],
        bookings: list,
        count: list.length,
      };
    }),
  };
})();

const panel = bookingById(calendarDay.selectedId);
const panelService = serviceById(panel.tenant, panel.serviceId);
const panelStaff = staffById(panel.tenant, panel.staffId);
const tableSelected = bookingById(tableSelectedId);
const calendarDayLong = dateLabel(calendarDay.date, "long");

// The booking record: Hye-jin's color appointment, booked online on Tuesday and paid in three
// minutes. The history lines come from the same describeEvent the page uses.
const record = bookingById("b-hyejin");
const recordService = serviceById(record.tenant, record.serviceId);
const recordStaff = staffById(record.tenant, record.staffId);
const recordCtx = {
  zone: "America/Chicago",
  staffNames: {},
  depositCents: recordService.depositCents,
};
const RECORD_HISTORY: HistoryItem[] = [
  {
    id: "h1",
    kind: "event",
    at: "2026-05-12T15:39:00Z",
    time: "Tue, May 12, 10:39 AM",
    line: describeEvent("created", "client", { status: "pending_payment" }, recordCtx),
    by: actorLabel("client"),
    reference: null,
  },
  {
    id: "h2",
    kind: "event",
    at: "2026-05-12T15:42:00Z",
    time: "Tue, May 12, 10:42 AM",
    line: describeEvent("deposit_paid", "system", {}, recordCtx),
    by: actorLabel("system"),
    reference: "pay_SampleTest0001",
  },
  {
    id: "h3",
    kind: "email",
    at: "2026-05-12T15:42:00Z",
    time: "Tue, May 12, 10:42 AM",
    emailKind: "confirmed",
    toName: record.client,
    href: "#outbox",
  },
];

export function DashboardSection() {
  return (
    <Section
      id="dashboard"
      note="Denser than the booking pages: 8 to 16px gaps, 12px cell padding. Status always has a word, never color alone. The dashboard keeps Slatehour's cobalt; tenant accents are for client-facing pages."
    >
      <div className="flex flex-col gap-12">
        <ShellSpecimens />
        <div className="grid gap-8 md:grid-cols-3">
          <Sub title="Booking status">
            <div className="flex flex-wrap gap-2">
              {(Object.keys(bookingStatus) as BookingStatus[]).map((s) => (
                <BookingStatusBadge key={s} status={s} />
              ))}
            </div>
          </Sub>
          <Sub title="Deposit status">
            <div className="flex flex-wrap gap-2">
              {(Object.keys(depositStatus) as Array<Exclude<DepositStatus, "none">>).map((s) => (
                <DepositBadge key={s} status={s} />
              ))}
            </div>
          </Sub>
          <Sub title="Plan status">
            <div className="flex flex-wrap gap-2">
              <Badge tone="success">Active</Badge>
              <Badge tone="warning">Past due</Badge>
              <Badge tone="neutral">Canceled</Badge>
            </div>
          </Sub>
        </div>

        <Sub title="Dense table: bookings">
          <TableFrame label="Bookings, sample">
            <Table density="dense" className="min-w-[760px]">
              <THead>
                <tr>
                  <Th>Date</Th>
                  <Th>Time</Th>
                  <Th>Client</Th>
                  <Th>Service</Th>
                  <Th>Staff</Th>
                  <Th>Status</Th>
                  <Th>Deposit</Th>
                </tr>
              </THead>
              <TBody>
                {ROWS.map((b) => (
                  <Tr key={b.id} selected={b.id === tableSelectedId}>
                    <Td className="whitespace-nowrap">{dateLabel(b.date)}</Td>
                    <Td className="whitespace-nowrap">{formatClock(b.start)}</Td>
                    <Td className="font-medium whitespace-nowrap">{b.client}</Td>
                    <Td>{serviceById(b.tenant, b.serviceId).name}</Td>
                    <Td>{staffById(b.tenant, b.staffId).name}</Td>
                    <Td>
                      <BookingStatusBadge status={b.status} />
                    </Td>
                    <Td>
                      <DepositBadge status={b.deposit} />
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </TableFrame>
          <p className="mt-2 text-xs text-ink-muted">
            {tableSelected.client}&apos;s row is selected. Hover any row.
          </p>
        </Sub>

        <Sub title="Bookings filters">
          <BookingsFilters
            action="/styleguide"
            filter={{
              from: "2026-05-01",
              to: "2026-05-31",
              status: "canceled",
              staffId: null,
              q: "ortiz",
            }}
            statuses={Object.entries(bookingStatus).map(([value, s]) => ({
              value,
              label: s.label,
            }))}
            people={staff["juniper-row"].map((p) => ({ id: p.id, name: p.name }))}
            clearable
          />
          <p className="mt-2 text-xs text-ink-muted">
            One row above the table, a plain GET form: every filtered view has its own address.
          </p>
        </Sub>

        <Sub title="Pages">
          <Pager page={2} pages={7} hrefFor={(n) => `#page-${n}`} />
        </Sub>

        <Sub title="Booking record">
          <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
            <BookingFacts
              client={record.client}
              contact={[record.email]}
              status={record.status}
              deposit={record.deposit}
              depositLabel={formatCents(recordService.depositCents)}
              facts={[
                {
                  label: "When",
                  value: `${dateLabel(record.date, "long")}, ${formatClock(record.start)} to ${formatClock(endTime(record))}`,
                },
                {
                  label: "Service",
                  value: `${recordService.name}, ${formatCents(recordService.priceCents)}`,
                },
                { label: "Staff", value: recordStaff.name },
                { label: "Booked", value: "Tue, May 12, 10:39 AM, online" },
              ]}
            />
            <BookingHistory items={RECORD_HISTORY} />
          </div>
        </Sub>

        <Sub title="Comfortable table: clients">
          <TableFrame label="Clients, sample">
            <Table density="comfortable" className="min-w-[560px]">
              <THead>
                <tr>
                  <Th>Name</Th>
                  <Th>Phone</Th>
                  <Th numeric>Visits</Th>
                  <Th>Last visit</Th>
                  <Th numeric>No-shows</Th>
                </tr>
              </THead>
              <TBody>
                {clients.map((c) => (
                  <Tr key={c.email}>
                    <Td>
                      <span className="block font-medium">{c.name}</span>
                      <span className="text-sm text-ink-muted">{c.email}</span>
                    </Td>
                    <Td className="whitespace-nowrap">
                      {c.phone || <span className="text-ink-muted">None</span>}
                    </Td>
                    <Td numeric>{c.visits}</Td>
                    <Td className="whitespace-nowrap">{dateLabel(c.lastVisit)}</Td>
                    <Td numeric>{c.noShows}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </TableFrame>
        </Sub>

        <div className="grid gap-8 lg:grid-cols-2">
          <Sub title="Empty table">
            <TableFrame label="Clients, empty">
              <Table density="dense">
                <THead>
                  <tr>
                    <Th>Name</Th>
                    <Th numeric>Visits</Th>
                    <Th>Last visit</Th>
                  </tr>
                </THead>
                <TBody>
                  <EmptyRow colSpan={3}>
                    <EmptyState title="No clients match “Whitfeld”." ruled={false}>
                      Check the spelling, or search by email instead.
                    </EmptyState>
                  </EmptyRow>
                </TBody>
              </Table>
            </TableFrame>
          </Sub>
          <Sub title="Loading table">
            <div role="status" aria-label="Loading bookings">
              <TableFrame label="Bookings, loading">
                <Table density="dense">
                  <THead>
                    <tr>
                      <Th>Date</Th>
                      <Th>Client</Th>
                      <Th>Service</Th>
                      <Th>Status</Th>
                    </tr>
                  </THead>
                  <TBody>
                    <SkeletonRows columns={4} rows={3} />
                  </TBody>
                </Table>
              </TableFrame>
            </div>
          </Sub>
        </div>

        <div className="grid gap-8 xl:grid-cols-[3fr_2fr]">
          <Sub title={`Day calendar: ${calendarDayLong}`}>
            <TableFrame label={`Day calendar, ${calendarDayLong}`} className="border-0">
              <div className="min-w-[420px] pt-2">
                <DayCalendar
                  dayLabel={`${calendarDayLong}, 2026`}
                  startHour={calendarDay.startHour}
                  endHour={calendarDay.endHour}
                  columns={COLUMNS}
                  now="11:20"
                  selectedId={calendarDay.selectedId}
                />
              </div>
            </TableFrame>
            <p className="mt-2 text-xs text-ink-muted">
              Booking blocks with a status edge, hatched buffers and breaks, time off and hours off
              on the sunk fill, the now line in mark. {panelStaff.name}&apos;s{" "}
              {panelService.name.toLowerCase()} is selected.
            </p>
          </Sub>
          <Sub title="Side panel">
            <div className="flex flex-col gap-6 bg-paper-sunk p-4">
              <SidePanelSurface title={`${panel.client}, ${formatClock(panel.start)}`}>
                <BookingPanelBody
                  booking={{
                    client: panel.client,
                    email: panel.email,
                    service: panelService.name,
                    staff: panelStaff.name,
                    when: `${calendarDayLong}, ${formatClock(panel.start)} to ${formatClock(endTime(panel))}`,
                    status: panel.status,
                    deposit: panel.deposit,
                  }}
                />
              </SidePanelSurface>
              <SidePanelSurface title="Loading">
                <BookingPanelBody loading />
              </SidePanelSurface>
            </div>
            <div className="mt-4">
              <SidePanelDemo />
            </div>
          </Sub>
        </div>

        <Sub title="Week calendar, all staff">
          <TableFrame label="Week calendar, sample" className="border-0">
            <div className="min-w-[860px] pt-2">
              <CalendarGrid view={WEEK} label="Week of May 11, 2026, Dana and Marisol" />
            </div>
          </TableFrame>
          <p className="mt-2 text-xs text-ink-muted">
            Days across, the mark ribbon on today. With everyone shown, the light ground is when
            anyone works, and overlapping bookings sit side by side with the person&apos;s name. The
            fixtures hold one day of bookings, so the other days show hours only.
          </p>
        </Sub>

        <div className="grid gap-8 xl:grid-cols-[3fr_2fr]">
          <Sub title="Calendar toolbar">
            <div className="flex flex-wrap items-center gap-3 border-y border-rule bg-paper py-3">
              <SegmentedLinks
                label="Calendar view, sample"
                options={[
                  { href: "#dashboard", label: "Day", current: true },
                  { href: "#dashboard", label: "Week", current: false },
                ]}
              />
              <SegmentedLinks
                label="Show as, sample"
                options={[
                  { href: "#dashboard", label: "Calendar", current: true },
                  { href: "#dashboard", label: "List", current: false },
                ]}
              />
            </div>
            <p className="mt-2 text-xs text-ink-muted">
              Segmented links, 2px radius, the current one in ink. Plain GET links, so every view
              has its own address.
            </p>
          </Sub>
          <Sub title="New booking (side panel)">
            <SidePanelSurface title="New booking">
              <NewBookingDemo
                slot={{ staffId: "dana", date: calendarDay.date, minute: 14 * 60 + 30 }}
                staff={DEMO_STAFF}
                services={DEMO_SERVICES}
                dates={[calendarDay.date]}
                startMin={calendarDay.startHour * 60}
                endMin={calendarDay.endHour * 60}
              />
            </SidePanelSurface>
          </Sub>
        </div>

        <Sub title="Service form">
          <ServiceForm
            slug="juniper-row"
            id={null}
            values={{
              ...EMPTY_SERVICE,
              name: "Gloss",
              category: "Color",
              price: "55",
              sortOrder: "9",
            }}
            categories={["Cuts", "Color", "Styling"]}
            depositsAllowed
            planLabel="Studio"
          />
        </Sub>

        <Sub title="Staff form">
          <StaffForm
            slug="juniper-row"
            id={null}
            values={{
              displayName: "",
              credentials: "",
              bio: "",
              sortOrder: "6",
              active: true,
              serviceIds: [],
            }}
            services={DEMO_SERVICES.slice(0, 4).map(({ id, name, detail }) => ({
              id,
              name,
              detail,
            }))}
          />
        </Sub>

        <Sub title="Plan full (sixth active staff on Studio)">
          <PlanFull
            planLabel="Studio"
            limit={5}
            next={{ label: "Practice", staff: 15 }}
            billingHref="#billing"
            backHref="#staff"
          />
        </Sub>

        <div className="grid gap-10 xl:grid-cols-2">
          <Sub title="Week editor: working hours">
            <WeekEditor
              slug="juniper-row"
              staffId="specimen"
              kind="hours"
              ranges={WEEK_HOURS}
              editable
            />
          </Sub>
          <Sub title="Week editor: breaks, read-only">
            <WeekEditor
              slug="juniper-row"
              staffId="specimen"
              kind="breaks"
              ranges={[{ weekday: 2, start: "13:00", end: "13:30", label: "Lunch" }]}
              editable={false}
            />
          </Sub>
        </div>

        <Sub title="Time off">
          <TimeOffPanel
            slug="juniper-row"
            staffId="specimen"
            zone="America/Chicago"
            today="2026-05-12"
            upcoming={[
              {
                id: "t1",
                startsAt: "2026-05-22T05:00:00.000Z",
                endsAt: "2026-05-23T05:00:00.000Z",
                allDay: true,
                reason: "Family wedding",
              },
              {
                id: "t2",
                startsAt: "2026-06-03T18:00:00.000Z",
                endsAt: "2026-06-03T22:00:00.000Z",
                allDay: false,
                reason: null,
              },
            ]}
            past={[]}
            bookingHref="#bookings"
          />
        </Sub>

        <Sub title="Rate card">
          <RateCard
            columns={(["starter", "studio", "practice"] as const).map((plan) => ({
              plan,
              name: PLAN_LIMITS[plan].label,
              price: plan === "starter" ? "Free" : formatCents(LIST_PRICE_USD_CENTS[plan]),
              features: PLAN_FEATURES[plan],
              current: plan === "studio",
              action:
                plan === "practice" ? (
                  <>
                    <SubscribeButton
                      slug="juniper-row"
                      plan="practice"
                      label="Subscribe to Practice"
                      describedBy="sg-bills"
                      preview="idle"
                    />
                    <p id="sg-bills" className="num text-sm text-ink-muted">
                      {testBillLine(formatMinor(680_000, "INR"))}
                    </p>
                  </>
                ) : undefined,
            }))}
          />
        </Sub>

        <div className="grid gap-10 md:grid-cols-2">
          <Sub title="After checkout: confirming">
            <SubscribeButton slug="juniper-row" plan="studio" label="" preview="confirming" />
          </Sub>
          <Sub title="After checkout: still waiting">
            <SubscribeButton slug="juniper-row" plan="studio" label="" preview="slow" />
          </Sub>
        </div>

        <div className="grid gap-10 md:grid-cols-2">
          <Sub title="Plan status: active">
            <PlanStatus
              badge={{ tone: "success", label: "Active" }}
              facts={[
                { label: "Plan", value: "Studio" },
                { label: "Next charge", value: "₹2,500 on June 13, 2026, test mode" },
              ]}
              action={<CancelPlan slug="juniper-row" planLabel="Studio" until="June 13, 2026" />}
            />
          </Sub>
          <Sub title="Plan status: canceled, running out">
            <PlanStatus
              badge={{ tone: "neutral", label: "Canceled" }}
              facts={[
                { label: "Plan", value: "Studio" },
                { label: "Runs until", value: "June 13, 2026" },
                { label: "Then", value: "Starter, with nothing more to pay" },
              ]}
            />
          </Sub>
          <Sub title="Plan change refused">
            <ChangePlan
              slug="juniper-row"
              plan="practice"
              planLabel="Practice"
              currentLabel="Studio"
              upgrade
              bills={formatMinor(680_000, "INR")}
              until={null}
              replaceLine={replaceLine("Studio")}
              preview={{
                message: "Razorpay can't change a subscription paid with an Indian card.",
              }}
            />
          </Sub>
        </div>

        <Sub title="Invoices">
          <InvoiceList
            rows={[
              {
                id: "inv_2",
                date: "May 14, 2026",
                period: "Thu, May 14 to Sat, Jun 13",
                amount: formatMinor(250_000, "INR"),
                status: { label: "Not paid", tone: "warning" },
                href: null,
              },
              {
                id: "inv_1",
                date: "April 14, 2026",
                period: "Tue, Apr 14 to Thu, May 14",
                amount: formatMinor(250_000, "INR"),
                status: { label: "Paid", tone: "success" },
                href: "https://razorpay.com",
              },
            ]}
          />
        </Sub>

        <div className="grid gap-10 md:grid-cols-2">
          <Sub title="Accent color, too light">
            <AccentField id="sg-accent" defaultValue={TOO_LIGHT} />
          </Sub>
          <Sub title="Pictures: uploads on, and switched off">
            <div className="flex flex-col gap-8">
              <ImageUpload
                slug="juniper-row"
                kind="logo"
                url={null}
                rule={`${IMAGE_RULES.logo.label}.`}
                accept=".svg,.png"
                maxBytes={IMAGE_RULES.logo.maxBytes}
                enabled
              />
              <ImageUpload
                slug="juniper-row"
                kind="cover"
                url={null}
                rule={`${IMAGE_RULES.cover.label}.`}
                accept=".jpg,.png"
                maxBytes={IMAGE_RULES.cover.maxBytes}
                enabled={false}
              />
            </div>
          </Sub>
        </div>

        <Sub title="Stat figures">
          <StatRow>
            <StatFigure
              label="Bookings"
              value="17"
              change={{ direction: "up", text: "3 more than February" }}
            />
            <StatFigure
              label="Service revenue"
              value="$1,300"
              change={{ direction: "down", text: "$85 less than February" }}
            />
            <StatFigure label="No-show rate" value="11.8%" change={{ direction: "flat" }} />
            <StatFigure label="Deposits collected" value={null} change={{ direction: "none" }} />
          </StatRow>
          <p className="mt-2 text-xs text-ink-muted">
            Up, down, flat and no data. Figures from the test-only Fixture Studio tenant (March
            2026); the February comparisons are sample values for the states.
          </p>
        </Sub>

        <Sub title="Bookings per day">
          <BookingsChart caption="Bookings per day" today="2026-05-12" days={CHART_DAYS} />
          <p className="mt-2 text-xs text-ink-muted">
            Sample counts for two weeks; today in primary. Hover a day for its number.
          </p>
        </Sub>
      </div>
    </Section>
  );
}

const SHELL = {
  base: "/dashboard/juniper-row",
  tenantName: "Juniper Row Salon",
  memberRole: "owner" as const,
  userLabel: "Dana",
  currentSlug: "juniper-row",
  outboxCount: 6,
  memberships: [
    {
      tenantId: "t1",
      tenantSlug: "juniper-row",
      tenantName: "Juniper Row Salon",
      role: "owner" as const,
      staffId: "s1",
    },
    {
      tenantId: "t2",
      tenantSlug: "stonecrop",
      tenantName: "Stonecrop Physical Therapy",
      role: "owner" as const,
      staffId: null,
    },
  ],
};

function ShellSpecimens() {
  return (
    <div className="flex flex-col gap-8">
      <div className="grid gap-8 md:grid-cols-[auto_auto_1fr]">
        <Sub title="Rail, 224px">
          <Rail
            {...SHELL}
            pathname="/dashboard/juniper-row/calendar"
            className="h-[620px] w-rail border border-rule"
          />
        </Sub>
        <Sub title="Rail at 1024px">
          <Rail
            {...SHELL}
            pathname="/dashboard/juniper-row/calendar"
            className="h-[620px] w-16 border border-rule"
          />
        </Sub>
        <div className="flex flex-col gap-8">
          <Sub title="Phone tabs">
            <div className="max-w-[390px] border border-rule">
              <BottomTabs
                base={SHELL.base}
                memberRole="owner"
                outboxCount={SHELL.outboxCount}
                pathname="/dashboard/juniper-row/bookings"
                className="static"
                more={<MoreFooter {...SHELL} />}
              />
            </div>
          </Sub>
          <Sub title="Page header">
            <div className="border border-rule bg-paper">
              <PageHeader title="Tuesday, May 12">
                <div className="num flex flex-col gap-1 text-base">
                  <p>14 bookings, 2 pending payment, first at 9:00 AM.</p>
                  <p className="text-ink-muted">Next: Ava Chen at 11:30 AM, Balayage with Dana.</p>
                  <p className="text-ink-muted">
                    Dana, Marisol, Theo and Priya are working; Jules is off.
                  </p>
                </div>
              </PageHeader>
            </div>
          </Sub>
          <p className="text-xs text-ink-muted">
            The rail marks the current section with an amber edge and the outbox sits below a rule
            with today&apos;s email count (demo mode). At 1024px it keeps only icons. On a phone,
            four tabs and More, which holds the other sections, the outbox and the business
            switcher. The switcher appears only for someone in more than one business.
          </p>
        </div>
      </div>
    </div>
  );
}
