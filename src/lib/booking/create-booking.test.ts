// @vitest-environment node
// createBooking and insertBookings against a scripted transaction: which reads, writes and
// savepoint statements happen, in what order, for each outcome. The same paths run against real
// Postgres in tests/integration/exclusion.test.ts (constraint, race, row security).
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import type { Tx } from "@/lib/db";
import { bookingEvents, bookings } from "@/lib/db/schema";
import {
  createBooking,
  type CreateInput,
  insertBookings,
  type NewBookingRow,
  type SlotChecks,
} from "./create";

const ALT = [{ start: "2026-05-14T16:00:00.000Z", staffId: "staff", staffName: "Ava" }];

/** Fake fresh reads: the slot is open unless told otherwise; every lookup is logged. */
function checks(log: string[], open = true): SlotChecks {
  return {
    slotIsOpen: async (_tx, ask) => {
      log.push(`recheck ${ask.staffId}`);
      return open;
    },
    freshAlternatives: async (_tx, ask) => {
      log.push(`alternatives ${ask.staffId}`);
      return ALT;
    },
  };
}

const dialect = new PgDialect();

type Script = {
  service?: object;
  /** The business's plan, read after the service: Starter takes no deposits. */
  plan?: string;
  member?: { active: boolean };
  links?: { serviceId: string }[];
  insertError?: unknown;
};

/** A stand-in for a Drizzle transaction: every builder chain resolves to the scripted rows. */
function scripted(script: Script) {
  const log: string[] = [];
  const reads = [
    script.service ? [script.service] : [],
    [{ plan: script.plan ?? "studio", subscriptionStatus: "active", pastDueSince: null }],
    script.member ? [script.member] : [],
    script.links ?? [],
  ];
  const chain = (name: string, result: () => unknown) => {
    const builder: Record<string, unknown> = {};
    for (const step of ["from", "where", "for", "set", "values", "returning"]) {
      builder[step] = (...args: unknown[]) => {
        if (step === "for") log.push(`${name} for ${String(args[0])}`);
        if (step === "values" && Array.isArray(args[0])) log.push(`${name} x${args[0].length}`);
        return builder;
      };
    }
    builder.then = (ok: (v: unknown) => unknown, fail: (e: unknown) => unknown) =>
      Promise.resolve().then(result).then(ok, fail);
    return builder;
  };
  const tx = {
    select: () => {
      const rows = reads.shift() ?? [];
      log.push("select");
      return chain("select", () => rows);
    },
    update: () => {
      log.push("update bookings");
      return chain("update", () => []);
    },
    insert: (table: unknown) => {
      const name = table === bookings ? "bookings" : table === bookingEvents ? "events" : "?";
      log.push(`insert ${name}`);
      return chain(`insert ${name}`, () => {
        if (name === "bookings" && script.insertError) throw script.insertError;
        return [{ id: "new-booking", status: "confirmed" }];
      });
    },
    execute: async (q: SQL) => {
      log.push(dialect.sqlToQuery(q).sql);
    },
  };
  return { tx: tx as unknown as Tx, log };
}

const service = {
  id: "svc",
  durationMin: 60,
  priceCents: 5000,
  depositCents: 0,
  bufferBeforeMin: 0,
  bufferAfterMin: 15,
  active: true,
};
const input: CreateInput = {
  tenantId: "tenant",
  serviceId: "svc",
  staffId: "staff",
  clientId: "client",
  start: new Date("2026-05-14T15:00:00Z"),
  now: new Date("2026-05-12T16:00:00Z"),
  source: "public",
  manageTokenHash: Buffer.alloc(32),
  actor: "client",
};
const ready = { service, member: { active: true }, links: [{ serviceId: "svc" }] };

describe("createBooking", () => {
  it("reads, clears stale holds, then inserts the booking and its event in a savepoint", async () => {
    const { tx, log } = scripted(ready);
    expect(await createBooking(tx, input, checks(log))).toEqual({
      ok: true,
      bookingId: "new-booking",
      status: "confirmed",
    });
    expect(log).toEqual([
      "select",
      "select",
      "select",
      "select for share",
      "select",
      "update bookings",
      "recheck staff",
      "savepoint create_booking",
      "insert bookings",
      "insert events",
      "release savepoint create_booking",
    ]);
  });

  it("NOT_FOUND for an unknown service or staff member, before any write", async () => {
    const noService = scripted({ ...ready, service: undefined });
    expect(await createBooking(noService.tx, input, checks(noService.log))).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    expect(noService.log).toEqual(["select"]);

    const noStaff = scripted({ ...ready, member: undefined });
    expect(await createBooking(noStaff.tx, input, checks(noStaff.log))).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    expect(noStaff.log).not.toContain("update bookings");
  });

  it("holds for a deposit on Studio, and takes none on Starter (F16.1)", async () => {
    const paid = { ...ready, service: { ...service, depositCents: 2000 } };
    const kind = async (plan: string) => {
      const { tx, log } = scripted({ ...paid, plan });
      const values: NewBookingRow[] = [];
      const insert = tx.insert.bind(tx);
      (tx as unknown as { insert: unknown }).insert = (table: typeof bookings) => {
        const b = insert(table) as unknown as { values: (v: NewBookingRow) => unknown };
        const real = b.values;
        b.values = (v) => {
          if (table === bookings) values.push(v);
          return real(v);
        };
        return b;
      };
      await createBooking(tx, input, checks(log));
      return values[0];
    };
    expect(await kind("studio")).toMatchObject({ depositCents: 2000, status: "pending_payment" });
    expect(await kind("starter")).toMatchObject({
      depositCents: 0,
      depositStatus: "none",
      status: "confirmed",
    });
  });

  it("STAFF_INACTIVE for an archived staff member", async () => {
    const { tx, log } = scripted({ ...ready, member: { active: false } });
    expect(await createBooking(tx, input, checks(log))).toEqual({
      ok: false,
      code: "STAFF_INACTIVE",
    });
    expect(log.some((l) => l.startsWith("insert"))).toBe(false);
  });

  it("passes on the plan's refusal without inserting", async () => {
    const { tx, log } = scripted({ ...ready, links: [{ serviceId: "other" }] });
    expect(await createBooking(tx, input, checks(log))).toEqual({
      ok: false,
      code: "STAFF_DOESNT_DO_SERVICE",
    });
    expect(log).not.toContain("savepoint create_booking");
  });

  it("SLOT_TAKEN when the exclusion constraint refuses, rolling back to the savepoint", async () => {
    const refusal = Object.assign(new Error("wrapped"), { cause: { code: "23P01" } });
    const { tx, log } = scripted({ ...ready, insertError: refusal });
    expect(await createBooking(tx, { ...input, staffChoice: "any" }, checks(log))).toEqual({
      ok: false,
      code: "SLOT_TAKEN",
      alternatives: ALT,
    });
    // Alternatives are read after the rollback, for the client's own staff choice.
    expect(log.slice(-3)).toEqual([
      "insert bookings",
      "rollback to savepoint create_booking",
      "alternatives any",
    ]);
  });

  it("records in the created event that a deposit wasn't taken", async () => {
    const { tx, log } = scripted({ ...ready, service: { ...service, depositCents: 2000 } });
    const values: unknown[] = [];
    const insert = tx.insert.bind(tx);
    (tx as unknown as { insert: typeof tx.insert }).insert = ((table: never) => {
      const b = insert(table) as unknown as { values: (v: unknown) => unknown };
      const original = b.values;
      b.values = (v: unknown) => {
        values.push(v);
        return original(v);
      };
      return b;
    }) as never;
    const r = await createBooking(
      tx,
      { ...input, status: { kind: "deposit_not_taken" } },
      checks(log),
    );
    expect(r).toMatchObject({ ok: true });
    expect(values[0]).toMatchObject({ status: "confirmed", depositStatus: "pending" });
    expect(values[1]).toMatchObject({ data: { status: "confirmed", deposit: "not_taken" } });
  });

  it("SLOT_TAKEN, before any insert, when the fresh recheck says the time is gone", async () => {
    const { tx, log } = scripted(ready);
    expect(await createBooking(tx, input, checks(log, false))).toEqual({
      ok: false,
      code: "SLOT_TAKEN",
      alternatives: ALT,
    });
    expect(log.slice(-2)).toEqual(["recheck staff", "alternatives staff"]);
    expect(log.some((l) => l.includes("savepoint"))).toBe(false);
  });

  it("rolls back to the savepoint and rethrows any other error", async () => {
    const other = Object.assign(new Error("disk full"), { code: "53100" });
    const { tx, log } = scripted({ ...ready, insertError: other });
    await expect(createBooking(tx, input, checks(log))).rejects.toBe(other);
    expect(log.at(-1)).toBe("rollback to savepoint create_booking");
  });
});

describe("insertBookings", () => {
  it("writes rows, then events, in chunks", async () => {
    const { tx, log } = scripted({});
    const rows = Array.from({ length: 5 }, () => ({}) as NewBookingRow);
    const events = Array.from({ length: 3 }, () => ({}) as never);
    await insertBookings(tx, rows, events, 2);
    expect(log).toEqual([
      "insert bookings",
      "insert bookings x2",
      "insert bookings",
      "insert bookings x2",
      "insert bookings",
      "insert bookings x1",
      "insert events",
      "insert events x2",
      "insert events",
      "insert events x1",
    ]);
  });

  it("does nothing for no rows", async () => {
    const { tx, log } = scripted({});
    await insertBookings(tx, []);
    expect(log).toEqual([]);
  });
});
