// @vitest-environment node
// The generator on its own: rules, volumes, determinism and the clock changes. The integration
// test (tests/integration/seed.test.ts) checks the same rules on rows read back from Postgres.
import { addDays, isoWeekday, localDateOf, localToUtc } from "@/lib/dates";
import { seedProblems, seedStats } from "./check";
import { JUNIPER, STONECROP, type TenantDef, type Weekday } from "./data";
import { generateFixtureSeed } from "./fixture";
import { FUTURE_DAYS, generateTenantSeed, isReopeningDay, SEED_NOW_LOCAL } from "./generate";
import { stableUuid } from "./random";
import { assertSeedTarget, parseSeedDate } from "./target";

const zero = () => Buffer.alloc(32);
const VOLUMES = {
  "juniper-row": { clients: 420, past: 1250, future: 200 },
  stonecrop: { clients: 310, past: 780, future: 150 },
} as const;

function run(def: TenantDef, today: string) {
  const rows = generateTenantSeed(def, today, { tokenHash: zero });
  const now = localToUtc(today, SEED_NOW_LOCAL, def.timezone)!;
  return { rows, now, stats: seedStats(rows, now, def.cancellationWindowHours) };
}

const within = (actual: number, target: number, share: number) =>
  expect(Math.abs(actual - target) / target, `${actual} vs ${target}`).toBeLessThanOrEqual(share);
const within5 = (actual: number, target: number) => within(actual, target, 0.05);

describe.each([JUNIPER, STONECROP])("$name seed", (def) => {
  // Every weekday as a seed date, plus the days after each 2026 clock change, when the past
  // weeks span the change (8 March, 1 November) and the seed's "now" sits right after it.
  const dates = [
    "2026-05-12",
    "2026-03-09",
    "2026-11-02",
    "2026-03-08",
    "2026-11-01",
    "2026-12-14",
    "2026-12-16",
    "2026-12-18",
    "2026-12-19",
  ];

  it.each(dates)("follows every rule for %s", (today) => {
    const { rows, now } = run(def, today);
    expect(seedProblems(rows, def.timezone, now)).toEqual([]);
  });

  // Past within 5%. Future within 10%: the fill rates decide it (DEMO_DATA.md section 4), and
  // quiet and busy days vary on purpose, so it moves more with the seed date.
  it.each(dates)("is within the volumes table for %s", (today) => {
    const { stats } = run(def, today);
    const v = VOLUMES[def.slug as keyof typeof VOLUMES];
    expect(stats.clients).toBe(v.clients);
    within5(stats.past, v.past);
    within(stats.future, v.future, 0.1);
  });

  it("has the status mix from DEMO_DATA.md", () => {
    const { stats } = run(def, "2026-05-12");
    const share = (n = 0, d: number) => n / d;
    const p = stats.pastStatus;
    expect(share(p.completed, stats.past)).toBeGreaterThan(0.83);
    expect(share(p.completed, stats.past)).toBeLessThan(0.89);
    expect(share(p.canceled, stats.past)).toBeGreaterThan(0.07);
    expect(share(p.canceled, stats.past)).toBeLessThan(0.11);
    expect(Math.abs(share(p.no_show, stats.past) - def.past.noShow)).toBeLessThan(0.015);
    expect(Math.abs(stats.canceledInPolicy / p.canceled! - 2 / 3)).toBeLessThan(0.08);
    const f = stats.futureStatus;
    expect(share(f.confirmed, stats.future)).toBeGreaterThan(0.95);
    expect(share(f.canceled ?? 0, stats.future)).toBeLessThan(0.05);
    expect(Object.keys(f).sort()).toEqual(
      def.slug === "juniper-row"
        ? ["canceled", "confirmed", "pending_payment"]
        : ["canceled", "confirmed"],
    );
  });

  it("gives the same rows for the same date, apart from the token hashes it is handed", () => {
    const a = generateTenantSeed(def, "2026-05-12", { tokenHash: zero });
    const b = generateTenantSeed(def, "2026-05-12", { tokenHash: zero });
    expect(b).toEqual(a);
    expect(a.tenant.id).toBe(stableUuid(`${def.slug}/tenant`));
  });

  it("asks for one token hash per booking", () => {
    let calls = 0;
    const rows = generateTenantSeed(def, "2026-05-12", {
      tokenHash: () => {
        calls += 1;
        return Buffer.alloc(32, calls % 256);
      },
    });
    expect(calls).toBe(rows.bookings.length);
  });

  it("uses only fictional contact details", () => {
    const { rows } = run(def, "2026-05-12");
    const area = def.slug === "juniper-row" ? "512" : "503";
    for (const c of rows.clients) {
      expect(c.email).toMatch(/^[a-z0-9-]+\.[a-z0-9-]+\d+@example\.com$/);
      if (c.phone) expect(c.phone).toMatch(new RegExp(`^\\+1${area}55501\\d\\d$`));
    }
    const withPhone = rows.clients.filter((c) => c.phone).length / rows.clients.length;
    expect(withPhone).toBeGreaterThan(0.3);
    expect(withPhone).toBeLessThan(0.5);
    expect(new Set(rows.clients.map((c) => c.email)).size).toBe(rows.clients.length);
  });
});

// The dashboard shows the next open day while the business is closed: Sunday and Monday at Juniper
// Row, Sunday at Stonecrop. Every seed weekday, both clock changes and the turn of the year, in
// the seed's own mode and the nightly reset's.
describe.each([JUNIPER, STONECROP])("$name on the first open day after a closed one", (def) => {
  const starts = ["2026-03-02", "2026-05-11", "2026-10-26", "2026-12-28"];
  const dates = starts.flatMap((d) => Array.from({ length: 7 }, (_, i) => addDays(d, i)));

  it.each(dates)("is as full as an ordinary day, with nobody left out (seeded %s)", (today) => {
    for (const busyToday of [false, true]) {
      const rows = generateTenantSeed(def, today, { tokenHash: zero, busyToday });
      const active = rows.bookings.filter((b) => b.status !== "canceled");
      const on = (date: string) =>
        active.filter((b) => localDateOf(b.startAt as Date, def.timezone) === date);
      const week = Array.from({ length: 7 }, (_, i) => addDays(today, i));
      const open = week.filter((d) => def.staff.some((s) => s.hours[isoWeekday(d) as Weekday]));
      const reopening = Array.from({ length: FUTURE_DAYS }, (_, i) => addDays(today, i)).filter(
        (d) => isReopeningDay(def, d),
      );
      expect(reopening.length).toBe(4);
      const average = open.reduce((sum, d) => sum + on(d).length, 0) / open.length;
      expect(on(reopening[0]!).length, `${reopening[0]}`).toBeGreaterThanOrEqual(average);
      for (const date of reopening) {
        for (const s of def.staff) {
          if (!s.hours[isoWeekday(date) as Weekday]) continue;
          const id = rows.staff.find((r) => r.displayName === s.displayName)!.id;
          const noon = localToUtc(date, "12:00", def.timezone)!;
          const off = rows.timeOff.some(
            (t) => t.staffId === id && (t.startsAt as Date) <= noon && noon < (t.endsAt as Date),
          );
          if (off) continue;
          const own = on(date).filter((b) => b.staffId === id).length;
          expect(own, `${s.displayName} on ${date}`).toBeGreaterThan(0);
        }
      }
    }
  });
});

describe("time off", () => {
  it("Juniper Row: Marisol's vacation week, Teo's Saturday afternoon, Jules and Dana in the past", () => {
    const { rows, now } = run(JUNIPER, "2026-05-12");
    const who = (id: string) => rows.staff.find((s) => s.id === id)!.displayName;
    const list = rows.timeOff.map((t) => ({
      who: who(t.staffId),
      starts: t.startsAt,
      days: ((t.endsAt as Date).getTime() - (t.startsAt as Date).getTime()) / 86_400_000,
      allDay: t.allDay,
      reason: t.reason,
    }));
    expect(list).toEqual([
      // Future week 3 is 26 May to 1 June; its Tuesday is 26 May.
      {
        who: "Marisol",
        starts: new Date("2026-05-26T05:00:00Z"),
        days: 7,
        allDay: true,
        reason: "Vacation",
      },
      // Next Saturday, 16 May, from 13:00 to the end of Teo's day at 17:00.
      {
        who: "Teo",
        starts: new Date("2026-05-16T18:00:00Z"),
        days: 4 / 24,
        allDay: false,
        reason: null,
      },
      {
        who: "Jules",
        starts: new Date("2026-04-24T05:00:00Z"),
        days: 1,
        allDay: true,
        reason: null,
      },
      // Two weeks ago is 28 April to 4 May: Wednesday 29 April, 10:00 to 13:00.
      {
        who: "Dana",
        starts: new Date("2026-04-29T15:00:00Z"),
        days: 3 / 24,
        allDay: false,
        reason: null,
      },
    ]);
    expect(list[2]!.starts < now && list[3]!.starts < now).toBe(true);
  });

  it("Stonecrop: Ben's course every other Friday, Ruth on a Monday, Sam on a past Saturday", () => {
    const { rows } = run(STONECROP, "2026-05-12");
    const who = (id: string) => rows.staff.find((s) => s.id === id)!.displayName;
    expect(
      rows.timeOff.map((t) => [who(t.staffId), (t.startsAt as Date).toISOString(), t.reason]),
    ).toEqual([
      ["Ben", "2026-05-15T07:00:00.000Z", "Course"],
      ["Ben", "2026-05-29T07:00:00.000Z", "Course"],
      // Future week 2 is 19 to 25 May.
      ["Ruth", "2026-05-25T07:00:00.000Z", null],
      ["Sam", "2026-04-18T07:00:00.000Z", null],
    ]);
  });
});

describe("the pending hold", () => {
  it("is exactly one, at Juniper Row, held 30 minutes from the seed's now", () => {
    const { rows, now } = run(JUNIPER, "2026-05-12");
    const holds = rows.bookings.filter((b) => b.status === "pending_payment");
    expect(holds).toHaveLength(1);
    expect(holds[0]).toMatchObject({ depositStatus: "pending", createdAt: now });
    expect((holds[0]!.holdExpiresAt as Date).getTime() - now.getTime()).toBe(30 * 60_000);
    expect(
      run(STONECROP, "2026-05-12").rows.bookings.some((b) => b.status === "pending_payment"),
    ).toBe(false);
  });
});

describe("Fixture Studio (tests only)", () => {
  it("has the 20 March bookings with the documented totals", () => {
    const rows = generateFixtureSeed(zero);
    const b = rows.bookings;
    const svcA = rows.services[0]!.id;
    const count = (f: (x: (typeof b)[number]) => boolean) => b.filter(f).length;
    expect(b).toHaveLength(20);
    expect(b.every((x) => (x.startAt as Date).toISOString().startsWith("2026-03"))).toBe(true);
    expect(count((x) => x.status === "completed")).toBe(15);
    expect(count((x) => x.status === "completed" && x.serviceId === svcA)).toBe(5);
    expect(b.filter((x) => x.status === "completed").reduce((s, x) => s + x.priceCents, 0)).toBe(
      130_000,
    );
    expect(count((x) => x.status === "no_show")).toBe(2);
    expect(count((x) => x.status === "canceled")).toBe(3);
    const collected = b.filter((x) => ["paid", "forfeited", "refunded"].includes(x.depositStatus));
    expect(collected).toHaveLength(13);
    expect(collected.reduce((s, x) => s + x.depositCents, 0)).toBe(26_000);
    expect(
      b.filter((x) => x.depositStatus === "refunded").reduce((s, x) => s + x.depositCents, 0),
    ).toBe(2_000);
    expect(seedProblems(rows, "America/Chicago", new Date("2026-04-01T12:00:00Z"))).toEqual([]);
  });
});

describe("seed target", () => {
  it("refuses a remote database unless allowed, without printing the URL", () => {
    const remote = "postgres://owner:fake-secret@ep-fake.example.invalid/neondb";
    expect(() => assertSeedTarget(remote, false)).toThrow(/isn't on this machine/);
    expect(() => assertSeedTarget(remote, false)).not.toThrow(/fake-secret/);
    expect(() => assertSeedTarget(remote, true)).not.toThrow();
    for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
      expect(() => assertSeedTarget(`postgres://o:p@${host}:5433/slatehour`, false)).not.toThrow();
    }
  });

  it.each([
    ["a host query parameter", "postgres://o:p@localhost/slatehour?host=remote.example"],
    ["a host parameter with no host part", "postgres:///slatehour?host=remote.example"],
    [
      "a later host parameter",
      "postgres://o:p@127.0.0.1:5433/slatehour?sslmode=disable&host=10.0.0.9",
    ],
  ])("decides from the host pg will use, not the URL's host part (%s)", (_label, url) => {
    expect(() => assertSeedTarget(url, false)).toThrow(/isn't on this machine/);
  });

  it("accepts a Unix socket on this machine", () => {
    expect(() =>
      assertSeedTarget("postgres://o:p@localhost/slatehour?host=/var/run/postgresql", false),
    ).not.toThrow();
  });

  it("checks the date", () => {
    expect(parseSeedDate("2026-05-12")).toBe("2026-05-12");
    expect(() => parseSeedDate("12/05/2026")).toThrow(/YYYY-MM-DD/);
  });
});
