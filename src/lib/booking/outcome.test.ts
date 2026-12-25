// @vitest-environment node
// markOutcome against a scripted transaction; tests/integration/dashboard.test.ts runs it on Postgres.
import type { Tx } from "@/lib/db";
import { depositAfterOutcome, markOutcome } from "./outcome";

const START = new Date("2026-05-12T15:00:00Z");
const AFTER = new Date("2026-05-12T16:30:00Z");
const BEFORE = new Date("2026-05-12T14:00:00Z");
const row = {
  id: "b1",
  tenantId: "t1",
  staffId: "s1",
  status: "confirmed",
  startAt: START,
  depositStatus: "paid",
};

function scripted(found: object | null) {
  const sets: Record<string, unknown>[] = [];
  const values: Record<string, unknown>[] = [];
  const chain = (result: () => unknown) => {
    const b: Record<string, unknown> = {};
    for (const step of ["from", "where", "for", "set", "values"]) {
      b[step] = (arg: Record<string, unknown>) => {
        if (step === "set") sets.push(arg);
        if (step === "values") values.push(arg);
        return b;
      };
    }
    b.then = (ok: (v: unknown) => unknown) => Promise.resolve().then(result).then(ok);
    return b;
  };
  const tx = {
    select: () => chain(() => (found ? [found] : [])),
    update: () => chain(() => []),
    insert: () => chain(() => []),
  };
  return { tx: tx as unknown as Tx, sets, values };
}

describe("depositAfterOutcome", () => {
  it("keeps a paid deposit on a no-show and changes nothing else", () => {
    expect(depositAfterOutcome("paid", "no_show")).toBe("forfeited");
    expect(depositAfterOutcome("paid", "completed")).toBe("paid");
    for (const d of ["none", "pending", "refund_due", "refunded", "forfeited"] as const) {
      expect(depositAfterOutcome(d, "no_show")).toBe(d);
    }
  });
});

describe("markOutcome", () => {
  it("marks a started confirmed booking completed and writes the event", async () => {
    const s = scripted(row);
    const r = await markOutcome(s.tx, {
      bookingId: "b1",
      outcome: "completed",
      actor: "owner",
      now: AFTER,
    });
    expect(r).toEqual({ ok: true, bookingId: "b1", depositStatus: "paid" });
    expect(s.sets[0]).toMatchObject({ status: "completed", depositStatus: "paid" });
    expect(s.values[0]).toMatchObject({ type: "completed", actor: "owner", data: {} });
  });

  it("a no-show keeps the paid deposit and records it", async () => {
    const s = scripted(row);
    const r = await markOutcome(s.tx, {
      bookingId: "b1",
      outcome: "no_show",
      actor: "staff",
      now: AFTER,
      onlyStaffId: "s1",
    });
    expect(r).toEqual({ ok: true, bookingId: "b1", depositStatus: "forfeited" });
    expect(s.values[0]).toMatchObject({ type: "no_show", data: { depositStatus: "forfeited" } });
  });

  it("refuses before the start, a booking not confirmed, someone else's and a missing one", async () => {
    expect(
      await markOutcome(scripted(row).tx, {
        bookingId: "b1",
        outcome: "completed",
        actor: "owner",
        now: BEFORE,
      }),
    ).toEqual({ ok: false, code: "NOT_STARTED" });
    expect(
      await markOutcome(scripted({ ...row, status: "canceled" }).tx, {
        bookingId: "b1",
        outcome: "completed",
        actor: "owner",
        now: AFTER,
      }),
    ).toEqual({ ok: false, code: "NOT_ACTIVE" });
    const other = scripted(row);
    expect(
      await markOutcome(other.tx, {
        bookingId: "b1",
        outcome: "no_show",
        actor: "staff",
        now: AFTER,
        onlyStaffId: "s2",
      }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(other.sets).toEqual([]);
    expect(
      await markOutcome(scripted(null).tx, {
        bookingId: "b1",
        outcome: "completed",
        actor: "owner",
        now: AFTER,
      }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
  });
});
