import { buildDay, dayParam, type DayBooking, type DayInput } from "./day";
import { todaySummary } from "./summary";

const ZONE = "America/Chicago";
const DANA = "00000000-0000-4000-8000-000000000001";
const MARISOL = "00000000-0000-4000-8000-000000000002";
const THEO = "00000000-0000-4000-8000-000000000003";

function booking(over: Partial<DayBooking> & { startAt: Date; endAt: Date }): DayBooking {
  return {
    id: crypto.randomUUID(),
    staffId: DANA,
    bufferBeforeMin: 0,
    bufferAfterMin: 0,
    status: "confirmed",
    depositStatus: "none",
    depositCents: 0,
    priceCents: 6500,
    serviceName: "Women's cut and style",
    clientName: "Lena Ortiz",
    clientEmail: "lena@example.com",
    clientPhone: null,
    ...over,
  };
}

function input(over: Partial<DayInput> = {}): DayInput {
  return {
    date: "2026-05-12",
    zone: ZONE,
    now: new Date("2026-05-12T16:05:00Z"), // 11:05 in Austin (CDT)
    staff: [
      { id: DANA, name: "Dana", active: true },
      { id: MARISOL, name: "Marisol", active: true },
      { id: THEO, name: "Theo", active: false },
    ],
    hours: [
      { staffId: DANA, start: "09:00:00", end: "17:00:00" },
      { staffId: MARISOL, start: "10:00:00", end: "14:00:00" },
      { staffId: MARISOL, start: "15:00:00", end: "19:00:00" },
    ],
    breaks: [{ staffId: DANA, start: "13:00:00", end: "13:45:00", label: "Lunch" }],
    timeOff: [],
    bookings: [],
    ...over,
  };
}

describe("buildDay", () => {
  it("spans the earliest start to the latest end of the day's hours, on whole hours", () => {
    const day = buildDay(input());
    expect(day.startMin).toBe(9 * 60);
    expect(day.endMin).toBe(19 * 60);
    expect(day.nowMin).toBe(11 * 60 + 5);
  });

  it("drops inactive staff with no bookings, keeps one with a booking that day", () => {
    expect(buildDay(input()).columns.map((c) => c.name)).toEqual(["Dana", "Marisol"]);
    const day = buildDay(
      input({
        bookings: [
          booking({
            staffId: THEO,
            startAt: new Date("2026-05-12T15:00:00Z"),
            endAt: new Date("2026-05-12T16:00:00Z"),
          }),
        ],
      }),
    );
    expect(day.columns.map((c) => c.name)).toEqual(["Dana", "Marisol", "Theo"]);
  });

  it("places bookings, split shifts and breaks by local minutes", () => {
    const day = buildDay(
      input({
        bookings: [
          booking({
            startAt: new Date("2026-05-12T15:00:00Z"),
            endAt: new Date("2026-05-12T16:00:00Z"),
          }),
        ],
      }),
    );
    const dana = day.columns[0]!;
    expect(dana.bookings[0]).toMatchObject({ startMin: 600, endMin: 660 });
    expect(dana.breaks).toEqual([{ startMin: 780, endMin: 825, label: "Lunch" }]);
    expect(day.columns[1]!.working).toEqual([
      { startMin: 600, endMin: 840 },
      { startMin: 900, endMin: 1140 },
    ]);
  });

  it("widens the range to show a booking and its buffers outside working hours", () => {
    const day = buildDay(
      input({
        bookings: [
          booking({
            startAt: new Date("2026-05-12T13:30:00Z"), // 8:30
            endAt: new Date("2026-05-12T14:00:00Z"),
            bufferBeforeMin: 15,
          }),
        ],
      }),
    );
    expect(day.startMin).toBe(8 * 60);
  });

  it("clamps time off that runs past the day to the day's edges", () => {
    const day = buildDay(
      input({
        timeOff: [
          {
            staffId: MARISOL,
            startsAt: new Date("2026-05-11T05:00:00Z"),
            endsAt: new Date("2026-05-14T05:00:00Z"),
            reason: null,
          },
        ],
      }),
    );
    expect(day.columns[1]!.timeOff).toEqual([{ startMin: 0, endMin: 1440, label: "Time off" }]);
  });

  it("shows 9 to 5 with no hours, and no now line on another day", () => {
    const day = buildDay(input({ hours: [], breaks: [], now: new Date("2026-05-13T16:00:00Z") }));
    expect([day.startMin, day.endMin, day.nowMin]).toEqual([540, 1020, null]);
  });

  it("on the spring-forward day, 9:00 is minute 540 and the now line follows the wall clock", () => {
    const day = buildDay(
      input({
        date: "2026-03-08",
        now: new Date("2026-03-08T16:30:00Z"), // 11:30 CDT
        bookings: [
          booking({
            startAt: new Date("2026-03-08T14:00:00Z"),
            endAt: new Date("2026-03-08T15:00:00Z"),
          }),
        ],
      }),
    );
    expect(day.columns[0]!.bookings[0]).toMatchObject({ startMin: 540, endMin: 600 });
    expect(day.nowMin).toBe(11 * 60 + 30);
  });

  it("on the fall-back day, a 9:00 booking is minute 540", () => {
    const day = buildDay(
      input({
        date: "2026-11-01",
        now: new Date("2026-11-01T12:00:00Z"),
        bookings: [
          booking({
            startAt: new Date("2026-11-01T15:00:00Z"),
            endAt: new Date("2026-11-01T16:00:00Z"),
          }),
        ],
      }),
    );
    expect(day.columns[0]!.bookings[0]).toMatchObject({ startMin: 540, endMin: 600 });
  });
});

/** The summary with ordinary spaces, to compare against plain text. */
const plain = (o: Record<string, string>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.replace(/[\u00a0\u202f]/g, " ")]));

describe("todaySummary", () => {
  const at = (h: number, m = 0) => new Date(Date.UTC(2026, 4, 12, h + 5, m));

  it("counts, pending payments, first start, the next booking and who is in", () => {
    const day = buildDay(
      input({
        bookings: [
          booking({ startAt: at(9), endAt: at(10) }),
          booking({
            startAt: at(11, 30),
            endAt: at(12, 30),
            clientName: "Ava Chen",
            serviceName: "Balayage",
          }),
          booking({ staffId: MARISOL, startAt: at(15), endAt: at(16), status: "pending_payment" }),
        ],
      }),
    );
    expect(plain(todaySummary(day, ZONE, at(11, 5)))).toEqual({
      counts: "3 bookings, 1 pending payment, first at 9:00 AM.",
      next: "Next: Ava Chen at 11:30 AM, Balayage with Dana.",
      people: "Dana and Marisol are working.",
    });
  });

  it("keeps each phrase on one line", () => {
    const day = buildDay(input({ bookings: [booking({ startAt: at(9), endAt: at(10) })] }));
    const s = todaySummary(day, ZONE, at(8));
    expect(s.counts).toMatch(/^1\u00a0booking, first\u00a0at\u00a09:00[\u00a0\u202f]AM\.$/);
    expect(s.next).toContain("with\u00a0Dana.");
  });

  it("an empty day, someone off, and a finished day", () => {
    const off = buildDay(
      input({
        timeOff: [{ staffId: MARISOL, startsAt: at(0), endsAt: at(23), reason: "Vacation" }],
      }),
    );
    expect(plain(todaySummary(off, ZONE, at(8)))).toEqual({
      counts: "No bookings.",
      next: "Nothing booked yet.",
      people: "Dana is working; Marisol is off.",
    });
    const done = buildDay(input({ bookings: [booking({ startAt: at(9), endAt: at(10) })] }));
    expect(plain(todaySummary(done, ZONE, at(18))).next).toBe("No more bookings today.");
    expect(plain(todaySummary(done, ZONE, at(18))).counts).toBe("1 booking, first at 9:00 AM.");
    expect(plain(todaySummary(buildDay(input({ hours: [] })), ZONE, at(8))).people).toBe(
      "Nobody is working.",
    );
  });
});

describe("dayParam", () => {
  const now = new Date("2026-05-12T03:00:00Z"); // still May 11 in Austin
  it("takes a real date and falls back to today in the zone", () => {
    expect(dayParam("2026-05-20", ZONE, now)).toBe("2026-05-20");
    expect(dayParam(undefined, ZONE, now)).toBe("2026-05-11");
    expect(dayParam("2026-02-30", ZONE, now)).toBe("2026-05-11");
    expect(dayParam("tomorrow", ZONE, now)).toBe("2026-05-11");
  });
});
