import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { PageHeader } from "@/components/dashboard/page-header";
import { StaffPicker } from "@/components/dashboard/staff-picker";
import { TimeOffPanel } from "@/components/dashboard/time-off-panel";
import { WeekEditor } from "@/components/dashboard/week-editor";
import { withTenant } from "@/lib/db";
import { dashboardAccess } from "@/lib/dashboard/access";
import { todayIn } from "@/lib/dashboard/bookings";
import { listStaff } from "@/lib/dashboard/catalog";
import { tenantFacts } from "@/lib/dashboard/queries";
import { loadSchedule, mayEditSchedule } from "@/lib/dashboard/schedule";
import { zoneName } from "@/lib/public/zone";

export const metadata: Metadata = { title: "Hours" };

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// Hours, breaks and time off (PRD F4). Owners pick a person and change all three; staff see their
// own hours and change their own breaks and time off (F4.5).
export default async function HoursPage({ params, searchParams }: Props) {
  await connection();
  const { slug } = await params;
  const base = `/dashboard/${slug}`;
  const access = await dashboardAccess(slug, `${base}/hours`);
  const asked = one((await searchParams).staff);
  const now = new Date();

  const { people, tenant, chosen, schedule } = await withTenant(access.tenantId, async (tx) => {
    const people = await listStaff(tx);
    const tenant = await tenantFacts(tx, access.tenantId);
    // Staff always see themselves; the owner sees whoever they picked, else themselves, else the first.
    const chosen =
      access.role === "staff"
        ? access.staffId
        : (people.find((p) => p.id === asked)?.id ??
          people.find((p) => p.id === access.staffId)?.id ??
          people[0]?.id ??
          null);
    const schedule = chosen ? await loadSchedule(tx, chosen, now) : null;
    return { people, tenant, chosen, schedule };
  });
  if (!chosen || !schedule) notFound();
  const person = people.find((p) => p.id === chosen)!;
  const zone = tenant.timezone;
  const owner = access.role === "owner";
  const breaksEditable = mayEditSchedule(access, chosen, "breaks");

  return (
    <main id="main" className="flex min-w-0 flex-col">
      <PageHeader
        title={owner ? `Hours for ${person.displayName}` : "Your hours"}
        actions={
          owner ? (
            <StaffPicker
              id="hours-staff"
              allLabel={null}
              value={chosen}
              staff={people.map((p) => ({
                id: p.id,
                name: p.active ? p.displayName : `${p.displayName} (off)`,
              }))}
              hrefFor={Object.fromEntries(people.map((p) => [p.id, `${base}/hours?staff=${p.id}`]))}
            />
          ) : null
        }
      >
        <p className="text-sm text-ink-muted">
          {owner
            ? `Times are in ${zoneName(zone, now)}. Changes apply to new bookings; existing bookings stay where they are.`
            : `Times are in ${zoneName(zone, now)}. The owner sets your working hours; your breaks and time off are yours to change.`}
        </p>
      </PageHeader>

      <div className="grid gap-10 px-4 py-6 md:px-8 min-[1400px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] min-[1400px]:gap-12">
        <div className="flex flex-col gap-10">
          <section aria-labelledby="hours-h" className="flex flex-col gap-3">
            <h2 id="hours-h" className="font-display text-xl">
              Working hours
            </h2>
            <WeekEditor
              key={`h-${chosen}`}
              slug={slug}
              staffId={chosen}
              kind="hours"
              ranges={schedule.hours}
              editable={owner}
            />
          </section>
          <section aria-labelledby="breaks-h" className="flex flex-col gap-3">
            <h2 id="breaks-h" className="font-display text-xl">
              Breaks
            </h2>
            <p className="text-sm text-ink-muted">
              Every week, inside working hours. Nobody can book over them.
            </p>
            <WeekEditor
              key={`b-${chosen}`}
              slug={slug}
              staffId={chosen}
              kind="breaks"
              ranges={schedule.breaks}
              editable={breaksEditable}
            />
          </section>
        </div>
        <section aria-labelledby="off-h" className="flex flex-col gap-3">
          <h2 id="off-h" className="font-display text-xl">
            Time off
          </h2>
          <TimeOffPanel
            key={`t-${chosen}`}
            slug={slug}
            staffId={chosen}
            zone={zone}
            today={todayIn(zone, now)}
            upcoming={schedule.upcoming}
            past={schedule.past}
            bookingHref={`${base}/bookings`}
          />
        </section>
      </div>
    </main>
  );
}
