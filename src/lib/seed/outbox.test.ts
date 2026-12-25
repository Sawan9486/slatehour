// @vitest-environment node
import { localToUtc } from "@/lib/dates";
import { JUNIPER, STONECROP } from "./data";
import { generateTenantSeed, SEED_NOW_LOCAL } from "./generate";
import {
  OUTBOX_CANCELLATIONS,
  OUTBOX_RECENT_BOOKINGS,
  OUTBOX_REMINDERS,
  planOutbox,
} from "./outbox";

const zero = () => Buffer.alloc(32);

describe.each([JUNIPER, STONECROP])("planOutbox for $slug", (def) => {
  const rows = generateTenantSeed(def, "2026-05-12", { tokenHash: zero });
  const now = localToUtc("2026-05-12", SEED_NOW_LOCAL, def.timezone)!;
  const plan = planOutbox(rows.bookings, now);
  const byId = new Map(rows.bookings.map((b) => [b.id!, b]));
  // Canceled bookings that are also among the 30 most recent have one confirmation, not two.
  const recentIds = new Set(
    rows.bookings
      .filter((b) => !["pending_payment", "expired"].includes(b.status!) && b.createdAt! <= now)
      .sort((a, b) => b.createdAt!.getTime() - a.createdAt!.getTime() || a.id!.localeCompare(b.id!))
      .slice(0, OUTBOX_RECENT_BOOKINGS)
      .map((b) => b.id!),
  );
  const overlap = () =>
    plan.filter((i) => i.kind === "canceled" && recentIds.has(i.bookingId)).length;

  it("about 45 emails: 30 recent confirmations, cancellations with theirs, 10 reminders", () => {
    const count = (k: string) => plan.filter((i) => i.kind === k).length;
    expect(count("canceled")).toBe(OUTBOX_CANCELLATIONS);
    expect(count("confirmed")).toBe(OUTBOX_RECENT_BOOKINGS + count("canceled") - overlap());
    expect(count("reminder")).toBe(OUTBOX_REMINDERS);
    expect(plan.length).toBeGreaterThanOrEqual(40);
    expect(plan.length).toBeLessThanOrEqual(55);
  });

  it("nothing is sent after the seed's now, or before its booking was made", () => {
    for (const item of plan) {
      const b = byId.get(item.bookingId)!;
      expect(item.at.getTime()).toBeLessThanOrEqual(now.getTime());
      expect(item.at.getTime()).toBeGreaterThanOrEqual(b.createdAt!.getTime());
      expect(["pending_payment", "expired"]).not.toContain(b.status);
    }
    expect([...plan].sort((a, b) => a.at.getTime() - b.at.getTime())).toEqual(plan);
  });

  it("a cancel follows its confirmation with SEQUENCE 1; reminders go a day before", () => {
    for (const item of plan.filter((i) => i.kind === "canceled")) {
      const confirmed = plan.find((i) => i.bookingId === item.bookingId && i.kind === "confirmed");
      expect(confirmed?.sequence).toBe(0);
      expect(item.sequence).toBe(1);
      expect(item.at.getTime()).toBeGreaterThan(confirmed!.at.getTime());
    }
    for (const item of plan.filter((i) => i.kind === "reminder")) {
      const b = byId.get(item.bookingId)!;
      expect(b.startAt!.getTime() - item.at.getTime()).toBe(86_400_000);
      if (b.status === "canceled")
        expect(b.canceledAt!.getTime()).toBeGreaterThan(item.at.getTime());
    }
  });

  it("is the same every time", () => {
    expect(planOutbox(rows.bookings, now)).toEqual(plan);
  });
});
