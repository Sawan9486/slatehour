// The answer for a start time must not depend on the range asked for. A
// booking rechecks a slot with a one-day query, so a page that offered it from a wider range must get
// the same answer. Single-day queries joined together equal one query over the whole range.
import { addDays } from "@/lib/dates";
import { computeSlots, type Slot, type SlotQuery } from "./compute-slots";
import { at, CHICAGO, everyDay, query, staffMember } from "./test-helpers";

const KATHMANDU = "Asia/Kathmandu";
const key = (s: Slot) => `${s.start.toISOString()} ${s.staffId}`;

function dayByDay(q: SlotQuery): string[] {
  const out: string[] = [];
  for (let d = q.from; d <= q.to; d = addDays(d, 1)) {
    out.push(...computeSlots({ ...q, from: d, to: d }).map(key));
  }
  return out;
}

const roundTheClock = (zone: string) =>
  staffMember({
    workingHours: everyDay("00:00", "24:00"),
    // A break and a booking near midnight, so edges aren't all free time.
    breaks: [{ weekday: 3, start: "23:00", end: "24:00" }],
    bookings: [
      {
        start: at("2026-06-05", "00:30", zone),
        blockStart: at("2026-06-05", "00:00", zone),
        blockEnd: at("2026-06-05", "01:30", zone),
      },
    ],
  });

describe("one slot, one answer, whatever the range", () => {
  it("offers 00:00 on 1 June in Kathmandu with a 30 min before-buffer, from either range", () => {
    const q = query({
      timezone: KATHMANDU,
      service: { durationMin: 30, bufferBeforeMin: 30, bufferAfterMin: 0 },
      staff: [staffMember({ workingHours: everyDay("00:00", "24:00") })],
      now: at("2026-05-20", "00:00", KATHMANDU),
    });
    const midnight = at("2026-06-01", "00:00", KATHMANDU).getTime();
    const has = (from: string, to: string) =>
      computeSlots({ ...q, from, to }).some((s) => s.start.getTime() === midnight);
    expect(has("2026-05-31", "2026-06-01")).toBe(true);
    expect(has("2026-06-01", "2026-06-01")).toBe(true);
  });

  it("offers the last start of the range when its after-buffer runs past midnight", () => {
    const q = query({
      timezone: KATHMANDU,
      service: { durationMin: 30, bufferBeforeMin: 0, bufferAfterMin: 30 },
      staff: [staffMember({ workingHours: everyDay("00:00", "24:00") })],
      now: at("2026-05-20", "00:00", KATHMANDU),
    });
    const late = at("2026-06-01", "23:15", KATHMANDU).getTime();
    const has = (from: string, to: string) =>
      computeSlots({ ...q, from, to }).some((s) => s.start.getTime() === late);
    expect(has("2026-06-01", "2026-06-02")).toBe(true);
    expect(has("2026-06-01", "2026-06-01")).toBe(true);
  });

  it("keeps the day before when minimum notice drops it, if a block reaches back into it", () => {
    // now is late on 31 May; notice puts the earliest start at 00:00 on 1 June.
    const q = query({
      timezone: KATHMANDU,
      service: { durationMin: 30, bufferBeforeMin: 30, bufferAfterMin: 0 },
      staff: [staffMember({ workingHours: everyDay("00:00", "24:00") })],
      now: at("2026-05-31", "23:00", KATHMANDU),
      minNoticeMin: 60,
      from: "2026-05-31",
      to: "2026-06-01",
    });
    expect(computeSlots(q)[0]?.start).toEqual(at("2026-06-01", "00:00", KATHMANDU));
  });

  it.each([
    ["no buffers", { durationMin: 45, bufferBeforeMin: 0, bufferAfterMin: 0 }],
    ["a before-buffer", { durationMin: 30, bufferBeforeMin: 30, bufferAfterMin: 0 }],
    ["an after-buffer", { durationMin: 60, bufferBeforeMin: 0, bufferAfterMin: 45 }],
    ["both, longer than a day", { durationMin: 600, bufferBeforeMin: 900, bufferAfterMin: 1200 }],
  ])("single days joined equal the whole range: %s", (_name, service) => {
    for (const zone of [KATHMANDU, CHICAGO]) {
      const q = query({
        timezone: zone,
        service,
        staff: [
          roundTheClock(zone),
          staffMember({
            id: "00000000-0000-4000-8000-00000000000b",
            name: "Blake",
            sortOrder: 1,
            workingHours: [
              ...everyDay("18:00", "24:00"),
              ...everyDay("00:00", "06:00"),
              ...everyDay("09:00", "12:00"),
            ],
          }),
        ],
        // Includes 1 November, the Chicago fall-back day.
        now: at("2026-10-28", "07:10", zone),
        minNoticeMin: 120,
        from: "2026-10-28",
        to: "2026-11-06",
      });
      const whole = computeSlots(q).map(key);
      expect(whole.length).toBeGreaterThan(0);
      expect(dayByDay(q)).toEqual(whole);
    }
  });
});
