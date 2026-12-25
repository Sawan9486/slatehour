// @vitest-environment node
// cancelByBusiness against a scripted transaction; the same paths run against Postgres in
// tests/integration/deposits.test.ts.
import type { Tx } from "@/lib/db";
import { cancelByBusiness, depositAfterCancel } from "./cancel";

const START = new Date("2026-05-20T15:00:00Z");
const EARLY = new Date("2026-05-12T12:00:00Z");
const LATE = new Date("2026-05-20T10:00:00Z");

const booking = {
  id: "b1",
  tenantId: "t1",
  staffId: "s1",
  status: "confirmed",
  startAt: START,
  depositStatus: "paid",
  windowHours: 24,
};

function scripted(row: object | null) {
  const sets: Record<string, unknown>[] = [];
  const values: Record<string, unknown>[] = [];
  const chain = (result: () => unknown) => {
    const b: Record<string, unknown> = {};
    for (const step of ["from", "innerJoin", "where", "for", "set", "values"]) {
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
    select: () => chain(() => (row ? [row] : [])),
    update: () => chain(() => []),
    insert: () => chain(() => []),
  };
  return { tx: tx as unknown as Tx, sets, values };
}

describe("depositAfterCancel", () => {
  it("refunds a paid deposit in policy, keeps it late unless refunded by choice", () => {
    expect(depositAfterCancel("paid", true, false)).toBe("refund_due");
    expect(depositAfterCancel("paid", false, false)).toBe("forfeited");
    expect(depositAfterCancel("paid", false, true)).toBe("refund_due");
    for (const s of ["none", "pending", "refund_due", "refunded", "forfeited"] as const) {
      expect(depositAfterCancel(s, false, true)).toBe(s);
    }
  });
});

describe("cancelByBusiness", () => {
  it("cancels in policy and marks the paid deposit refund_due", async () => {
    const s = scripted(booking);
    expect(await cancelByBusiness(s.tx, { bookingId: "b1", actor: "owner", now: EARLY })).toEqual({
      ok: true,
      bookingId: "b1",
      depositStatus: "refund_due",
      refundDue: true,
    });
    expect(s.sets[0]).toMatchObject({
      status: "canceled",
      canceledBy: "owner",
      holdExpiresAt: null,
    });
    expect(s.values[0]).toMatchObject({
      type: "canceled",
      actor: "owner",
      data: { inPolicy: true, depositStatus: "refund_due" },
    });
  });

  it("late: forfeited, or refunded when the owner chooses", async () => {
    const kept = scripted(booking);
    expect(
      await cancelByBusiness(kept.tx, { bookingId: "b1", actor: "staff", now: LATE }),
    ).toMatchObject({ depositStatus: "forfeited", refundDue: false });
    const given = scripted(booking);
    expect(
      await cancelByBusiness(given.tx, {
        bookingId: "b1",
        actor: "owner",
        now: LATE,
        refundLate: true,
      }),
    ).toMatchObject({ depositStatus: "refund_due", refundDue: true });
  });

  it("leaves an unpaid deposit alone and records no change", async () => {
    const s = scripted({ ...booking, depositStatus: "pending", status: "pending_payment" });
    expect(
      await cancelByBusiness(s.tx, { bookingId: "b1", actor: "owner", now: EARLY }),
    ).toMatchObject({ ok: true, depositStatus: "pending", refundDue: false });
    expect(s.values[0]).toMatchObject({ data: { inPolicy: true } });
  });

  it("refuses unknown and inactive bookings", async () => {
    expect(
      await cancelByBusiness(scripted(null).tx, { bookingId: "x", actor: "owner", now: EARLY }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    for (const status of ["canceled", "expired", "completed", "no_show"]) {
      expect(
        await cancelByBusiness(scripted({ ...booking, status }).tx, {
          bookingId: "b1",
          actor: "owner",
          now: EARLY,
        }),
      ).toEqual({ ok: false, code: "NOT_ACTIVE" });
    }
  });

  it("lets staff cancel only their own bookings", async () => {
    const other = scripted(booking);
    expect(
      await cancelByBusiness(other.tx, {
        bookingId: "b1",
        actor: "staff",
        now: EARLY,
        onlyStaffId: "s2",
      }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(other.sets).toEqual([]);
    const own = scripted(booking);
    const r = await cancelByBusiness(own.tx, {
      bookingId: "b1",
      actor: "staff",
      now: EARLY,
      onlyStaffId: "s1",
    });
    expect(r.ok).toBe(true);
  });
});
