import { toMinutes } from "@/lib/clock";
import {
  bookingById,
  bookings,
  calendarDay,
  clients,
  flows,
  endTime,
  footprint,
  HOLDS_TIME,
  hoursUntil,
  isoWeekday,
  minutesUntil,
  serviceById,
  staff,
  staffById,
  tableBookingIds,
  tenants,
  timeOff,
  type DemoBooking,
  type TenantKey,
} from "@/lib/demo/fixtures";

// The /styleguide samples are portfolio screenshots for a product that prevents double bookings,
// so they must obey the DEMO_DATA.md rules themselves. Each check returns readable problems.

type Placed = {
  tenant: TenantKey;
  date: string;
  start: string;
  serviceId: string;
  staffId: string;
};

function workProblems(p: Placed, what: string): string[] {
  const person = staffById(p.tenant, p.staffId);
  const service = serviceById(p.tenant, p.serviceId);
  const problems: string[] = [];
  if (!person.serviceIds.includes(p.serviceId)) {
    problems.push(`${what}: ${person.name} doesn't do ${service.name}`);
  }
  const day = isoWeekday(p.date);
  const hours = person.hours[day];
  const f = footprint(p);
  if (!hours) {
    problems.push(`${what}: ${person.name} doesn't work on ${p.date}`);
    return problems;
  }
  if (f.from < toMinutes(hours.start) || f.to > toMinutes(hours.end)) {
    problems.push(`${what}: outside ${person.name}'s hours ${hours.start}-${hours.end}`);
  }
  const brk = person.breaks[day];
  if (brk && f.from < toMinutes(brk.end) && toMinutes(brk.start) < f.to) {
    problems.push(`${what}: overlaps ${person.name}'s break ${brk.start}-${brk.end}`);
  }
  for (const t of timeOff) {
    if (t.tenant !== p.tenant || t.staffId !== p.staffId || t.date !== p.date) continue;
    if (f.from < toMinutes(t.end) && toMinutes(t.start) < f.to) {
      problems.push(`${what}: overlaps ${person.name}'s time off ${t.start}-${t.end}`);
    }
  }
  return problems;
}

function overlaps(a: Placed, b: Placed): boolean {
  if (a.tenant !== b.tenant || a.staffId !== b.staffId || a.date !== b.date) return false;
  const fa = footprint(a);
  const fb = footprint(b);
  return fa.from < fb.to && fb.from < fa.to;
}

const isFinished = (b: DemoBooking) => b.status === "completed" || b.status === "no_show";

/** True when the booking's end is after the tenant's "now". */
function endsAfterNow(b: DemoBooking): boolean {
  return minutesUntil(b.tenant, b.date, endTime(b)) > 0;
}

describe("demo fixtures follow DEMO_DATA.md", () => {
  it("every booking is a service its person does, inside their hours, clear of breaks", () => {
    const problems = bookings.flatMap((b) => workProblems(b, `${b.id} (${b.client})`));
    expect(problems).toEqual([]);
  });

  it("no two bookings that hold time overlap for one person, buffers included", () => {
    const active = bookings.filter((b) => HOLDS_TIME.includes(b.status));
    const problems: string[] = [];
    active.forEach((a, i) =>
      active.slice(i + 1).forEach((b) => {
        if (overlaps(a, b)) problems.push(`${a.id} overlaps ${b.id}`);
      }),
    );
    expect(problems).toEqual([]);
  });

  it("finished statuses only on bookings that have ended; holds only in the future", () => {
    const problems = bookings.flatMap((b) => {
      if (isFinished(b) && endsAfterNow(b)) return [`${b.id} is ${b.status} but hasn't ended`];
      if (b.status === "pending_payment" && !endsAfterNow(b)) return [`${b.id} hold is past`];
      return [];
    });
    expect(problems).toEqual([]);
  });

  it("has exactly one pending-payment hold per tenant that has bookings (DEMO_DATA seed rule)", () => {
    const holds = bookings.filter((b) => b.status === "pending_payment");
    expect(holds.map((b) => b.tenant)).toEqual(["juniper-row"]);
  });

  it("deposit states match the service and status", () => {
    const problems = bookings.flatMap((b) => {
      const hasDeposit = serviceById(b.tenant, b.serviceId).depositCents > 0;
      if (!hasDeposit && b.deposit !== "none") return [`${b.id}: deposit on a no-deposit service`];
      const expected: Record<string, string[]> = {
        confirmed: hasDeposit ? ["paid"] : ["none"],
        completed: hasDeposit ? ["paid"] : ["none"],
        pending_payment: ["pending"],
        no_show: hasDeposit ? ["forfeited"] : ["none"],
        canceled: hasDeposit ? ["refund_due", "refunded", "forfeited"] : ["none"],
        expired: ["none"],
      };
      return expected[b.status]!.includes(b.deposit)
        ? []
        : [`${b.id}: ${b.status} with deposit ${b.deposit}`];
    });
    expect(problems).toEqual([]);
  });

  it("time off sits inside working hours", () => {
    const problems = timeOff.flatMap((t) => {
      const hours = staffById(t.tenant, t.staffId).hours[isoWeekday(t.date)];
      return hours && t.start >= hours.start && t.end <= hours.end
        ? []
        : [`time off for ${t.staffId} on ${t.date} is outside working hours`];
    });
    expect(problems).toEqual([]);
  });

  it("the table covers every booking and every status and deposit badge", () => {
    expect(new Set(tableBookingIds).size).toBe(
      bookings.filter((b) => b.tenant === "juniper-row").length,
    );
    const shown = tableBookingIds.map(bookingById);
    for (const status of [
      "confirmed",
      "pending_payment",
      "completed",
      "no_show",
      "canceled",
      "expired",
    ]) {
      expect(shown.map((b) => b.status)).toContain(status);
    }
    for (const deposit of ["none", "pending", "paid", "refund_due", "refunded", "forfeited"]) {
      expect(shown.map((b) => b.deposit)).toContain(deposit);
    }
  });

  it("the calendar's people work that day and its selected block is theirs", () => {
    for (const id of calendarDay.staffIds) {
      expect(staffById(calendarDay.tenant, id).hours[isoWeekday(calendarDay.date)]).toBeDefined();
    }
    const selected = bookingById(calendarDay.selectedId);
    expect(selected.date).toBe(calendarDay.date);
    expect(calendarDay.staffIds).toContain(selected.staffId);
  });

  it("client rows agree with the bookings", () => {
    const problems = clients.flatMap((c) => {
      const theirs = bookings.filter((b) => b.email === c.email);
      const out: string[] = [];
      for (const b of theirs) {
        if (b.client !== c.name) out.push(`${b.id} names ${b.client}, client row says ${c.name}`);
        if (b.status === "completed" && b.date > c.lastVisit) {
          out.push(`${c.name}: last visit ${c.lastVisit} is before completed ${b.date}`);
        }
      }
      const noShows = theirs.filter((b) => b.status === "no_show").length;
      if (c.noShows < noShows) out.push(`${c.name}: ${c.noShows} no-shows, ${noShows} in bookings`);
      if (c.lastVisit > tenants["juniper-row"].now.date)
        out.push(`${c.name}: last visit in future`);
      return out;
    });
    expect(problems).toEqual([]);
  });

  it("one client name per email", () => {
    const byEmail = new Map<string, Set<string>>();
    for (const b of bookings)
      byEmail.set(b.email, (byEmail.get(b.email) ?? new Set()).add(b.client));
    expect([...byEmail].filter(([, names]) => names.size > 1)).toEqual([]);
  });
});

describe.each(Object.keys(flows) as TenantKey[])("%s booking flow", (tenant) => {
  const flow = flows[tenant];
  const own = bookingById(flow.bookingId);
  const others = bookings.filter((b) => b.id !== own.id && HOLDS_TIME.includes(b.status));

  it("the chooser lists exactly the people who do the service", () => {
    const doers = staff[tenant]
      .filter((p) => p.serviceIds.includes(flow.serviceId))
      .map((p) => p.id);
    expect([...flow.chooserStaffIds].sort()).toEqual(doers.sort());
    for (const id of flow.fullyBookedStaffIds) expect(flow.chooserStaffIds).toContain(id);
  });

  it("every slot is workable, free, and not owned by a disabled person", () => {
    const problems = flow.slots.flatMap((slot) => {
      const placed = {
        tenant,
        date: flow.date,
        start: slot.time,
        serviceId: flow.serviceId,
        staffId: slot.staffId,
      };
      const out = workProblems(placed, `slot ${slot.time}`);
      if (!flow.chooserStaffIds.includes(slot.staffId))
        out.push(`slot ${slot.time}: ${slot.staffId} isn't on the chooser`);
      if (flow.fullyBookedStaffIds.includes(slot.staffId))
        out.push(`slot ${slot.time}: owned by disabled ${slot.staffId}`);
      for (const b of others)
        if (overlaps(placed, b)) out.push(`slot ${slot.time} overlaps ${b.id}`);
      // Later slots must also be clear of the booking the selected slot became.
      if (slot.time !== flow.selected.time && overlaps(placed, own))
        out.push(`slot ${slot.time} overlaps ${own.id}`);
      return out;
    });
    expect(problems).toEqual([]);
  });

  it("the selected slot, its booking and the card agree", () => {
    expect(flow.slots).toContainEqual(flow.selected);
    expect(own).toMatchObject({
      tenant,
      date: flow.date,
      start: flow.selected.time,
      staffId: flow.selected.staffId,
      serviceId: flow.serviceId,
    });
  });

  it("the booking is still ahead of now", () => {
    expect(endsAfterNow(own)).toBe(true);
  });

  it("service rows are offered services, with one of each state", () => {
    const ids = flow.serviceRows.map((r) => r.serviceId);
    for (const id of ids) serviceById(tenant, id);
    expect(flow.serviceRows.find((r) => r.state === "selected")?.serviceId).toBe(flow.serviceId);
    const unavailable = flow.serviceRows.filter((r) => r.state === "unavailable");
    for (const r of unavailable) {
      // Unavailable means everyone who does it is fully booked.
      const doers = staff[tenant]
        .filter((p) => p.serviceIds.includes(r.serviceId))
        .map((p) => p.id);
      expect(doers.every((d) => flow.fullyBookedStaffIds.includes(d))).toBe(true);
    }
  });

  it("the policy card's example is inside the window and ahead", () => {
    const hours = hoursUntil(tenant, flow.insideWindow.date, flow.insideWindow.time);
    expect(hours).toBeGreaterThan(0);
    expect(hours).toBeLessThan(tenants[tenant].windowHours);
  });
});
