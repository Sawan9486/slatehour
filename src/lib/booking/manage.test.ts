// @vitest-environment node
// rescheduleByToken and cancelByToken against a scripted transaction: what is read, written and
// refused, in what order. The same paths run against Postgres in tests/integration/manage.test.ts.
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import type { Tx } from "@/lib/db";
import { cancelByToken, rescheduleByToken, type ManageChecks } from "./manage";

const dialect = new PgDialect();
const START = new Date("2026-05-20T15:00:00Z");
const NOW = new Date("2026-05-12T12:00:00Z");
const NEW = new Date("2026-05-21T16:00:00Z");

const booking = {
  id: "b1",
  tenantId: "t1",
  serviceId: "svc",
  staffId: "dana",
  status: "confirmed",
  startAt: START,
  endAt: new Date(START.getTime() + 60 * 60_000),
  bufferBeforeMin: 0,
  bufferAfterMin: 15,
  depositStatus: "pending",
  windowHours: 24,
};

function scripted(row: object | null, opts: { updateError?: unknown } = {}) {
  const log: string[] = [];
  const sets: unknown[] = [];
  const values: unknown[] = [];
  let updates = 0;
  const chain = (name: string, result: () => unknown) => {
    const b: Record<string, unknown> = {};
    for (const step of ["from", "innerJoin", "where", "for", "set", "values"]) {
      b[step] = (...args: unknown[]) => {
        if (step === "for") log.push(`${name} for ${String(args[0])}`);
        if (step === "set") sets.push(args[0]);
        if (step === "values") values.push(args[0]);
        return b;
      };
    }
    b.then = (ok: (v: unknown) => unknown, fail: (e: unknown) => unknown) =>
      Promise.resolve().then(result).then(ok, fail);
    return b;
  };
  const tx = {
    select: () => chain("select", () => (row ? [row] : [])),
    update: () => {
      updates += 1;
      const n = updates;
      log.push("update bookings");
      return chain("update", () => {
        // The first update clears stale holds; the second moves the booking.
        if (n === 2 && opts.updateError) throw opts.updateError;
        return [];
      });
    },
    insert: () => {
      log.push("insert event");
      return chain("insert", () => []);
    },
    execute: async (q: SQL) => {
      log.push(dialect.sqlToQuery(q).sql);
    },
  };
  return { tx: tx as unknown as Tx, log, sets, values };
}

function checks(log: string[], o: { open?: boolean; anyone?: string | null } = {}): ManageChecks {
  return {
    slotIsOpen: async (_tx, ask) => {
      log.push(`recheck ${ask.staffId} excluding ${ask.excludeBookingId}`);
      return o.open ?? true;
    },
    freshAlternatives: async (_tx, ask) => {
      log.push(`alternatives ${ask.staffId}`);
      return [{ start: "2026-05-21T17:00:00.000Z", staffId: "dana", staffName: "Dana" }];
    },
    staffForAnyone: async (_tx, ask) => {
      log.push(`anyone excluding ${ask.excludeBookingId}`);
      return o.anyone === undefined ? "teo" : o.anyone;
    },
  };
}

const move = (
  s: ReturnType<typeof scripted>,
  staffChoice = "dana",
  start = NEW,
  now = NOW,
  o = {},
) =>
  rescheduleByToken(
    s.tx,
    { tokenHash: Buffer.alloc(32), staffChoice, start, now },
    checks(s.log, o),
  );

describe("rescheduleByToken", () => {
  it("locks, rechecks without its own time, moves the booking and raises the sequence", async () => {
    const s = scripted(booking);
    expect(await move(s)).toEqual({ ok: true, bookingId: "b1", previousStart: START });
    expect(s.log).toEqual([
      "select for update",
      "recheck dana excluding b1",
      "update bookings",
      "savepoint reschedule_booking",
      "update bookings",
      "insert event",
      "release savepoint reschedule_booking",
    ]);
    const moved = s.sets[1] as Record<string, unknown>;
    expect(moved).toMatchObject({
      staffId: "dana",
      startAt: NEW,
      endAt: new Date(NEW.getTime() + 60 * 60_000),
      blockStartAt: NEW,
      blockEndAt: new Date(NEW.getTime() + 75 * 60_000),
      reminderSentAt: null,
      updatedAt: NOW,
    });
    expect(dialect.sqlToQuery(moved.icsSequence as SQL).sql).toBe('"bookings"."ics_sequence" + 1');
    expect(s.values[0]).toMatchObject({
      type: "rescheduled",
      actor: "client",
      data: { from: START.toISOString(), to: NEW.toISOString() },
    });
  });

  it("anyone: takes the engine's person and records the change of person", async () => {
    const s = scripted(booking);
    expect(await move(s, "any")).toMatchObject({ ok: true });
    expect(s.log[1]).toBe("anyone excluding b1");
    expect(s.values[0]).toMatchObject({ data: { staffFrom: "dana", staffTo: "teo" } });
  });

  it("NOT_FOUND for an unknown token or one 30 days past the appointment", async () => {
    expect(await move(scripted(null))).toEqual({ ok: false, code: "NOT_FOUND" });
    const late = new Date(booking.endAt.getTime() + 30 * 86_400_000 + 1);
    expect(await move(scripted(booking), "dana", NEW, late)).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
  });

  it("NOT_ALLOWED inside the window, with nothing written", async () => {
    const s = scripted(booking);
    const inside = new Date(START.getTime() - 23 * 3_600_000);
    expect(await move(s, "dana", NEW, inside)).toEqual({
      ok: false,
      code: "NOT_ALLOWED",
      reason: "outside_window",
    });
    expect(s.log).toEqual(["select for update"]);
  });

  it("SAME_TIME for the time and person it already has", async () => {
    expect(await move(scripted(booking), "dana", START)).toEqual({ ok: false, code: "SAME_TIME" });
  });

  it("SLOT_TAKEN with alternatives when nobody or not this person has the time", async () => {
    const nobody = scripted(booking);
    expect(await move(nobody, "any", NEW, NOW, { anyone: null })).toMatchObject({
      ok: false,
      code: "SLOT_TAKEN",
    });
    expect(nobody.log.at(-1)).toBe("alternatives any");
    const closed = scripted(booking);
    expect(await move(closed, "dana", NEW, NOW, { open: false })).toMatchObject({
      code: "SLOT_TAKEN",
      alternatives: [{ start: "2026-05-21T17:00:00.000Z" }],
    });
    expect(closed.log.some((l) => l.includes("savepoint"))).toBe(false);
  });

  it("an exclusion violation rolls back to the savepoint and offers alternatives", async () => {
    const refusal = Object.assign(new Error("x"), { code: "23P01" });
    const s = scripted(booking, { updateError: refusal });
    expect(await move(s)).toMatchObject({ ok: false, code: "SLOT_TAKEN" });
    expect(s.log.slice(-2)).toEqual([
      "rollback to savepoint reschedule_booking",
      "alternatives dana",
    ]);
  });

  it("rethrows any other error after rolling back", async () => {
    const other = Object.assign(new Error("disk"), { code: "53100" });
    const s = scripted(booking, { updateError: other });
    await expect(move(s)).rejects.toBe(other);
    expect(s.log.at(-1)).toBe("rollback to savepoint reschedule_booking");
  });
});

describe("cancelByToken", () => {
  const cancel = (s: ReturnType<typeof scripted>, now = NOW) =>
    cancelByToken(s.tx, { tokenHash: Buffer.alloc(32), now });

  it("cancels by the client, raises the sequence, keeps an untaken deposit as it was", async () => {
    const s = scripted(booking);
    expect(await cancel(s)).toEqual({ ok: true, bookingId: "b1", refundDue: false });
    expect(s.sets[0]).toMatchObject({
      status: "canceled",
      canceledAt: NOW,
      canceledBy: "client",
      depositStatus: "pending",
    });
    expect(s.values[0]).toMatchObject({ type: "canceled", actor: "client", data: {} });
  });

  it("a paid deposit becomes refund_due, for the caller to refund after the commit", async () => {
    const s = scripted({ ...booking, depositStatus: "paid" });
    expect(await cancel(s)).toEqual({ ok: true, bookingId: "b1", refundDue: true });
    expect(s.sets[0]).toMatchObject({ depositStatus: "refund_due" });
    expect(s.values[0]).toMatchObject({ data: { depositStatus: "refund_due" } });
  });

  it("refuses unknown tokens, the window, and canceled bookings", async () => {
    expect(await cancel(scripted(null))).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(await cancel(scripted(booking), new Date(START.getTime() - 3_600_000))).toEqual({
      ok: false,
      code: "NOT_ALLOWED",
      reason: "outside_window",
    });
    expect(await cancel(scripted({ ...booking, status: "canceled" }))).toEqual({
      ok: false,
      code: "NOT_ALLOWED",
      reason: "canceled",
    });
  });
});
