// PRD F5.8: 30 days of slots for 5 staff in under 50 ms. A busy, realistic month: split shifts,
// lunch breaks, a day of time off each and two bookings every day.
import { addDays } from "@/lib/dates";
import { computeSlots, type StaffAvailability } from "./compute-slots";
import { at, query } from "./test-helpers";

const FROM = "2026-06-01";
const DAYS = 30;

function busyStaff(n: number): StaffAvailability {
  const bookings = [];
  for (let d = 0; d < DAYS; d++) {
    const date = addDays(FROM, d);
    for (const h of [9, 14]) {
      const time = `${String(h).padStart(2, "0")}:${n % 2 ? "15" : "00"}`;
      const start = at(date, time);
      bookings.push({
        start,
        blockStart: start,
        blockEnd: new Date(start.getTime() + 30 * 60_000),
      });
    }
  }
  return {
    id: `00000000-0000-4000-8000-00000000000${n}`,
    name: `Staff ${n}`,
    sortOrder: n,
    workingHours: [1, 2, 3, 4, 5, 6].flatMap((weekday) => [
      { weekday, start: "08:00:00", end: "12:00:00" },
      { weekday, start: "13:00:00", end: "19:00:00" },
    ]),
    breaks: [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: "15:00", end: "15:30" })),
    timeOff: [
      { start: at(addDays(FROM, n * 3), "00:00"), end: at(addDays(FROM, n * 3 + 1), "00:00") },
    ],
    bookings,
  };
}

it("computes 30 days for 5 staff in under 50 ms", () => {
  const q = query({
    now: at("2026-05-31", "12:00"),
    from: FROM,
    to: addDays(FROM, DAYS - 1),
    staff: [1, 2, 3, 4, 5].map(busyStaff),
    service: { durationMin: 45, bufferBeforeMin: 10, bufferAfterMin: 10 },
    horizonDays: 60,
    minNoticeMin: 120,
  });
  const first = computeSlots(q); // warm-up, and a sanity check on the result
  expect(first.length).toBeGreaterThan(400);

  const runs: number[] = [];
  for (let i = 0; i < 15; i++) {
    const t0 = performance.now();
    computeSlots(q);
    runs.push(performance.now() - t0);
  }
  runs.sort((a, b) => a - b);
  const median = runs[Math.floor(runs.length / 2)]!;
  console.info(
    `computeSlots, 30 days x 5 staff: median ${median.toFixed(2)} ms, worst ${runs.at(-1)!.toFixed(2)} ms`,
  );
  expect(median).toBeLessThan(50);
});
