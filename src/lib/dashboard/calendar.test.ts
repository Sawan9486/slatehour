import { assignLanes, dayView, mondayOf, union, weekView, type CalBooking } from "./calendar";
import { buildDay, type DayBooking, type DayInput } from "./day";

const ZONE = "America/Chicago";
const DANA = "00000000-0000-4000-8000-000000000001";
const MARISOL = "00000000-0000-4000-8000-000000000002";

function lane(id: string, startMin: number, endMin: number): CalBooking {
  return { id, startMin, endMin, lane: 0, lanes: 1 } as CalBooking;
}

function booking(
  staffId: string,
  startAt: string,
  endAt: string,
  over: Partial<DayBooking> = {},
): DayBooking {
  return {
    id: crypto.randomUUID(),
    staffId,
    startAt: new Date(startAt),
    endAt: new Date(endAt),
    bufferBeforeMin: 0,
    bufferAfterMin: 15,
    status: "confirmed",
    depositStatus: "paid",
    depositCents: 6000,
    priceCents: 24500,
    serviceName: "Balayage",
    clientName: "Ava Chen",
    clientEmail: "ava@example.com",
    clientPhone: "(512) 555-0142",
    ...over,
  };
}

function input(date: string, over: Partial<DayInput> = {}): DayInput {
  return {
    date,
    zone: ZONE,
    now: new Date("2026-05-12T16:05:00Z"),
    staff: [
      { id: DANA, name: "Dana", active: true },
      { id: MARISOL, name: "Marisol", active: true },
    ],
    hours: [
      { staffId: DANA, start: "10:00:00", end: "17:00:00" },
      { staffId: MARISOL, start: "12:00:00", end: "19:00:00" },
    ],
    breaks: [],
    timeOff: [],
    bookings: [],
    ...over,
  };
}

describe("assignLanes", () => {
  it("puts overlapping bookings side by side and gives the cluster one lane count", () => {
    const out = assignLanes([
      lane("a", 600, 660),
      lane("b", 630, 690),
      lane("c", 660, 720),
      lane("d", 800, 830),
    ]);
    const by = Object.fromEntries(out.map((b) => [b.id, [b.lane, b.lanes]]));
    expect(by).toEqual({ a: [0, 2], b: [1, 2], c: [0, 2], d: [0, 1] });
  });

  it("doesn't change its input", () => {
    const list = [lane("a", 600, 660), lane("b", 600, 660)];
    assignLanes(list);
    expect(list.map((b) => b.lane)).toEqual([0, 0]);
  });
});

describe("union", () => {
  it("merges touching and overlapping ranges", () => {
    expect(
      union([
        { startMin: 720, endMin: 1140 },
        { startMin: 600, endMin: 720 },
        { startMin: 1200, endMin: 1260 },
      ]),
    ).toEqual([
      { startMin: 600, endMin: 1140 },
      { startMin: 1200, endMin: 1260 },
    ]);
  });
});

describe("mondayOf", () => {
  it("finds the Monday, across a month and a year", () => {
    expect(mondayOf("2026-05-12")).toBe("2026-05-11");
    expect(mondayOf("2026-05-11")).toBe("2026-05-11");
    expect(mondayOf("2026-05-17")).toBe("2026-05-11");
    expect(mondayOf("2027-01-01")).toBe("2026-12-28");
  });
});

describe("dayView", () => {
  it("writes times in the zone and keeps the deposit and price as text", () => {
    const day = buildDay(
      input("2026-05-12", {
        bookings: [booking(MARISOL, "2026-05-12T19:30:00Z", "2026-05-12T22:30:00Z")],
      }),
    );
    const view = dayView(day, ZONE, new Date("2026-05-12T16:05:00Z"), "2026-05-12");
    expect(view.nowLabel?.replace(/\s/g, " ")).toBe("11:05 AM");
    expect(view.columns.map((c) => [c.name, c.count, c.isToday])).toEqual([
      ["Dana", 0, true],
      ["Marisol", 1, true],
    ]);
    const first = view.columns[1]!.bookings[0]!;
    expect([first.startLabel, first.endLabel].map((t) => t.replace(/\s/g, " "))).toEqual([
      "2:30 PM",
      "5:30 PM",
    ]);
    expect(first).toMatchObject({
      dayLabel: "Tuesday, May 12",
      price: "$245",
      depositLabel: "$60",
      staffName: "Marisol",
      startMin: 870,
      endMin: 1050,
    });
  });
});

describe("weekView", () => {
  const monday = "2026-05-11";
  const days = (bookings: DayBooking[], now = new Date("2026-05-12T16:05:00Z")) =>
    Array.from({ length: 7 }, (_, i) => {
      const date = `2026-05-${String(11 + i).padStart(2, "0")}`;
      return buildDay(
        input(date, {
          now,
          bookings: bookings.filter((b) => b.startAt.toISOString().slice(0, 10) === date),
        }),
      );
    });

  it("everyone: the hours anyone works, overlapping bookings in lanes, today marked", () => {
    const list = [
      booking(DANA, "2026-05-12T17:00:00Z", "2026-05-12T18:00:00Z"),
      booking(MARISOL, "2026-05-12T17:30:00Z", "2026-05-12T18:30:00Z"),
    ];
    const view = weekView(days(list), ZONE, new Date("2026-05-12T16:05:00Z"), "2026-05-12", null);
    expect(view.columns.map((c) => c.date)[0]).toBe(monday);
    expect(view.columns.map((c) => [c.weekday, c.dayOfMonth])[1]).toEqual(["Tue", "12"]);
    const tuesday = view.columns[1]!;
    expect(tuesday.isToday).toBe(true);
    expect(tuesday.staffId).toBeNull();
    expect(tuesday.working).toEqual([{ startMin: 600, endMin: 1140 }]);
    expect(tuesday.bookings.map((b) => [b.staffName, b.lane, b.lanes])).toEqual([
      ["Dana", 0, 2],
      ["Marisol", 1, 2],
    ]);
    expect(view.nowMin).toBe(665);
  });

  it("one person: only their bookings and their own hours", () => {
    const list = [
      booking(DANA, "2026-05-12T17:00:00Z", "2026-05-12T18:00:00Z"),
      booking(MARISOL, "2026-05-12T17:30:00Z", "2026-05-12T18:30:00Z"),
    ];
    const later = new Date("2026-05-20T16:05:00Z");
    const view = weekView(days(list, later), ZONE, later, "2026-05-20", MARISOL);
    const tuesday = view.columns[1]!;
    expect(tuesday.staffId).toBe(MARISOL);
    expect(tuesday.working).toEqual([{ startMin: 720, endMin: 1140 }]);
    expect(tuesday.bookings.map((b) => b.staffName)).toEqual(["Marisol"]);
    expect(view.columns.some((c) => c.isToday)).toBe(false);
    expect(view.nowMin).toBeNull();
  });
});
