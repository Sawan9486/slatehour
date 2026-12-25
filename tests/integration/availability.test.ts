// GET /api/t/{slug}/availability against real Postgres, as the app role (row security on):
// parameters, 404s for unknown and foreign IDs, the response shape, the display zone, and which
// bookings block time (confirmed and live holds do; expired holds and cancellations don't).
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import { tenantPublicBySlug } from "@/lib/db/lookup";
import { bookings, services, staff, tenants, workingHours } from "@/lib/db/schema";
import { planBooking } from "@/lib/booking/create";
import { unusableTokenHash } from "@/lib/booking/tokens";
import { localTimeOf } from "@/lib/dates";
import { CACHE_OK, handleAvailability } from "@/lib/slots/handler";
import {
  adminDb,
  appDb,
  createMiniTenant,
  insertBooking,
  type MiniTenant,
  plainService,
} from "./helpers";

const ZONE = "America/Chicago";
const NOW = new Date("2026-06-01T12:00:00Z"); // Monday 07:00 in Chicago
const DAY = "2026-06-02"; // Tuesday; the mini tenant's booking: Ava 10:00 to 10:45, +15 after

let admin: Database;
let app: Database;
let t: MiniTenant;
let other: MiniTenant;

type Body = {
  timezone: string;
  slots: { start: string; end: string; staffId: string; staffName: string }[];
  error?: string;
  fieldErrors?: Record<string, string[]>;
};

async function get(slug: string, query: Record<string, string>, now = NOW) {
  const url = new URL(`http://localhost:3200/api/t/${slug}/availability`);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  const res = await handleAvailability(
    {
      findTenant: (s) => tenantPublicBySlug(app.pool, s),
      withTenant: (id, fn) => app.withTenant(id, fn),
      now: () => now,
    },
    slug,
    url,
  );
  return {
    status: res.status,
    cache: res.headers.get("cache-control"),
    body: (await res.json()) as Body,
  };
}

const day = (extra: Record<string, string> = {}) => ({
  serviceId: t.serviceIds.plain,
  from: DAY,
  to: DAY,
  ...extra,
});

const wall = (body: Body) => body.slots.map((s) => localTimeOf(new Date(s.start), ZONE));

/** "HH:mm" from start to end inclusive, every 15 minutes. */
function range(start: string, end: string): string[] {
  const m = (x: string) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3));
  const out = [];
  for (let i = m(start); i <= m(end); i += 15) {
    out.push(`${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}`);
  }
  return out;
}

async function weekdays(db: Database, tenant: MiniTenant) {
  await db.withTenant(tenant.id, (tx) =>
    tx.insert(workingHours).values(
      tenant.staffIds.flatMap((staffId) =>
        [1, 2, 3, 4, 5].map((weekday) => ({
          tenantId: tenant.id,
          staffId,
          weekday,
          startLocal: "09:00",
          endLocal: "17:00",
        })),
      ),
    ),
  );
}

beforeAll(async () => {
  admin = adminDb();
  app = appDb();
  const suffix = randomUUID().slice(0, 8);
  t = await createMiniTenant(admin, `avail-${suffix}`);
  other = await createMiniTenant(admin, `avail-other-${suffix}`);
  await weekdays(admin, t);
  await weekdays(admin, other);
});

afterAll(async () => {
  for (const id of [t.id, other.id]) {
    await admin.withTenant(id, (tx) => tx.delete(tenants).where(eq(tenants.id, id)));
  }
  await app.end();
  await admin.end();
});

describe("answers", () => {
  it("one staff member's slots, around their booking, in the tenant's zone", async () => {
    const { status, cache, body } = await get(t.slug, day({ staffId: t.staffIds[0] }));
    expect(status).toBe(200);
    expect(cache).toBe(CACHE_OK);
    expect(body.timezone).toBe(ZONE);
    // 45 minutes + 15 after: 09:00 ends its block at 10:00, touching the booking.
    expect(wall(body)).toEqual(["09:00", ...range("11:00", "16:00")]);
    expect(body.slots[0]).toEqual({
      start: "2026-06-02T09:00:00.000-05:00",
      end: "2026-06-02T09:45:00.000-05:00",
      staffId: t.staffIds[0],
      staffName: "Ava",
    });
  });

  it("anyone available: one slot per start, to whoever has fewer bookings that day", async () => {
    const { body } = await get(t.slug, day());
    expect(wall(body)).toEqual(range("09:00", "16:00"));
    expect(new Set(body.slots.map((s) => s.staffName))).toEqual(new Set(["Bo"]));
  });

  it("the same instants with Kolkata offsets when tz is given", async () => {
    const plain = await get(t.slug, day());
    const { body } = await get(t.slug, day({ tz: "Asia/Kolkata" }));
    expect(body.timezone).toBe("Asia/Kolkata");
    expect(body.slots[0]!.start).toBe("2026-06-02T19:30:00.000+05:30");
    expect(body.slots.map((s) => Date.parse(s.start))).toEqual(
      plain.body.slots.map((s) => Date.parse(s.start)),
    );
  });

  it("applies the tenant's minimum notice and horizon", async () => {
    const late = await get(t.slug, day(), new Date("2026-06-02T15:00:00Z")); // 10:00 local
    expect(wall(late.body)[0]).toBe("12:00"); // 120 minutes' notice
    const far = await get(t.slug, {
      serviceId: t.serviceIds.plain,
      from: "2026-08-03",
      to: "2026-08-03",
    });
    expect(far.body.slots).toEqual([]); // 63 days ahead, past the 60-day horizon
  });

  it("an empty list when nobody does the service", async () => {
    await admin.withTenant(t.id, (tx) =>
      tx.update(staff).set({ active: false }).where(eq(staff.tenantId, t.id)),
    );
    try {
      const { status, body } = await get(t.slug, day());
      expect(status).toBe(200);
      expect(body.slots).toEqual([]);
    } finally {
      await admin.withTenant(t.id, (tx) =>
        tx.update(staff).set({ active: true }).where(eq(staff.tenantId, t.id)),
      );
    }
  });
});

describe("which bookings block time", () => {
  const bo = () => t.staffIds[1];

  async function hold(start: string, holdExpiresAt: Date) {
    const plan = planBooking({
      tenantId: t.id,
      service: {
        id: t.serviceIds.deposit,
        active: true,
        durationMin: 60,
        priceCents: 10000,
        depositCents: 2000,
        bufferBeforeMin: 0,
        bufferAfterMin: 0,
      },
      staffId: bo(),
      staffServiceIds: new Set([t.serviceIds.deposit]),
      clientId: t.clientIds[1],
      start: new Date(start),
      status: { kind: "hold", holdExpiresAt },
      now: NOW,
      source: "public",
      manageTokenHash: unusableTokenHash(),
    });
    if (!plan.ok) throw new Error(plan.code);
    await admin.withTenant(t.id, (tx) => tx.insert(bookings).values(plan.row));
    return plan.row.id!;
  }

  afterEach(async () => {
    await admin.withTenant(t.id, (tx) =>
      tx.delete(bookings).where(eq(bookings.staffId, t.staffIds[1])),
    );
  });

  it("a live hold blocks; an expired one is free before the sweeper runs", async () => {
    await hold("2026-06-02T18:00:00Z", new Date(NOW.getTime() + 30 * 60_000)); // 13:00 local
    await hold("2026-06-02T20:00:00Z", new Date(NOW.getTime() - 60_000)); // 15:00, expired
    const { body } = await get(t.slug, day({ staffId: bo() }));
    // 45 + 15 block: 12:00 touches 13:00; 12:15 to 13:45 overlap the live hold (13:00 to 14:00).
    expect(wall(body)).toEqual([...range("09:00", "12:00"), ...range("14:00", "16:00")]);
  });

  it("canceled, expired and completed bookings don't block", async () => {
    for (const status of ["canceled", "expired", "completed"] as const) {
      await admin.withTenant(t.id, (tx) =>
        insertBooking(tx, {
          tenantId: t.id,
          staffId: bo(),
          serviceId: t.serviceIds.plain,
          clientId: t.clientIds[1],
          start: new Date("2026-06-02T16:00:00Z"),
          status,
        }),
      );
    }
    const { body } = await get(t.slug, day({ staffId: bo() }));
    expect(wall(body)).toEqual(range("09:00", "16:00"));
  });
});

describe("round-the-clock hours: one slot, one answer, whatever the range", () => {
  let rt: MiniTenant;
  const FROM = "2026-06-01";
  const TO = "2026-06-07";

  const getRt = (query: Record<string, string>) => get(rt.slug, query);
  const keys = (body: Body) => body.slots.map((x) => `${x.start} ${x.staffId}`);

  beforeAll(async () => {
    rt = await createMiniTenant(admin, `avail-rt-${randomUUID().slice(0, 8)}`);
    await admin.withTenant(rt.id, async (tx) => {
      await tx.insert(workingHours).values(
        rt.staffIds.flatMap((staffId) =>
          [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
            tenantId: rt.id,
            staffId,
            weekday,
            startLocal: "00:00",
            endLocal: "24:00",
          })),
        ),
      );
      // A before-buffer on the plain service, so blocks reach back over midnight too.
      await tx
        .update(services)
        .set({ bufferBeforeMin: 30 })
        .where(eq(services.id, rt.serviceIds.plain));
      // Bo: a booking that crosses midnight into 3 June (23:30 + 45 + 15 after).
      await insertBooking(tx, {
        tenantId: rt.id,
        staffId: rt.staffIds[1],
        serviceId: rt.serviceIds.plain,
        clientId: rt.clientIds[1],
        start: new Date("2026-06-03T04:30:00Z"), // 2 June 23:30 in Chicago
        service: { ...plainService, bufferBeforeMin: 30 },
      });
    });
  });

  afterAll(async () => {
    await admin.withTenant(rt.id, (tx) => tx.delete(tenants).where(eq(tenants.id, rt.id)));
  });

  it("offers 00:00 on a day queried alone, before-buffer and all", async () => {
    const { status, body } = await getRt({
      serviceId: rt.serviceIds.plain,
      staffId: rt.staffIds[0],
      from: "2026-06-04",
      to: "2026-06-04",
    });
    expect(status).toBe(200);
    expect(wall(body)[0]).toBe("00:00");
    expect(wall(body).at(-1)).toBe("23:45"); // its block runs on into 5 June's hours
  });

  it.each([
    ["plain (30 before, 15 after)", "plain"],
    ["with deposit (no buffers)", "deposit"],
  ] as const)("single days joined equal the week, %s", async (_name, which) => {
    for (const staffId of ["any", rt.staffIds[1]]) {
      const base = { serviceId: rt.serviceIds[which], staffId };
      const whole = await getRt({ ...base, from: FROM, to: TO });
      expect(whole.status).toBe(200);
      const joined: string[] = [];
      for (let i = 1; i <= 7; i++) {
        const d = `2026-06-0${i}`;
        joined.push(...keys((await getRt({ ...base, from: d, to: d })).body));
      }
      expect(keys(whole.body).length).toBeGreaterThan(0);
      expect(joined).toEqual(keys(whole.body));
    }
  });

  it("the booking across midnight blocks the start of the next day, queried alone", async () => {
    const { body } = await getRt({
      serviceId: rt.serviceIds.plain,
      staffId: rt.staffIds[1],
      from: "2026-06-03",
      to: "2026-06-03",
    });
    // Booked block: 23:00 to 00:30. A new block needs 30 before, so 01:00 is the first start.
    expect(wall(body)[0]).toBe("01:00");
  });
});

describe("refuses", () => {
  it("404 for an unknown, malformed or reserved slug", async () => {
    for (const slug of ["no-such-tenant", "Bad_Slug", "api"]) {
      const { status, body, cache } = await get(slug, day());
      expect([status, body, cache]).toEqual([404, { error: "NOT_FOUND" }, "no-store"]);
    }
  });

  it("404 for another tenant's service or staff member, not 403", async () => {
    const foreignService = await get(t.slug, day({ serviceId: other.serviceIds.plain }));
    expect(foreignService.status).toBe(404);
    const foreignStaff = await get(t.slug, day({ staffId: other.staffIds[0] }));
    expect(foreignStaff.status).toBe(404);
    // And the other way round: the IDs work on their own tenant's path.
    expect((await get(other.slug, { ...day(), serviceId: other.serviceIds.plain })).status).toBe(
      200,
    );
  });

  it("404 for an inactive service, an unknown one, or staff who don't do it", async () => {
    expect((await get(t.slug, day({ serviceId: randomUUID() }))).status).toBe(404);
    expect((await get(t.slug, day({ staffId: randomUUID() }))).status).toBe(404);

    await admin.withTenant(t.id, (tx) =>
      tx.update(services).set({ active: false }).where(eq(services.id, t.serviceIds.plain)),
    );
    try {
      expect((await get(t.slug, day())).status).toBe(404);
    } finally {
      await admin.withTenant(t.id, (tx) =>
        tx.update(services).set({ active: true }).where(eq(services.id, t.serviceIds.plain)),
      );
    }

    await admin.withTenant(t.id, (tx) =>
      tx.update(staff).set({ active: false }).where(eq(staff.id, t.staffIds[0])),
    );
    try {
      expect((await get(t.slug, day({ staffId: t.staffIds[0] }))).status).toBe(404);
    } finally {
      await admin.withTenant(t.id, (tx) =>
        tx.update(staff).set({ active: true }).where(eq(staff.id, t.staffIds[0])),
      );
    }
  });

  it("400 with field errors for bad parameters, without touching the database", async () => {
    let lookups = 0;
    const url = new URL(
      `http://localhost:3200/api/t/${t.slug}/availability?from=2026-06-02&to=2026-07-02`,
    );
    const res = await handleAvailability(
      {
        findTenant: async () => {
          lookups += 1;
          return null;
        },
        withTenant: () => Promise.reject(new Error("not reached")),
        now: () => NOW,
      },
      t.slug,
      url,
    );
    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      error: "VALIDATION",
      fieldErrors: { serviceId: [expect.any(String)] },
    });
    expect(lookups).toBe(0);
  });

  it.each([
    ["9999-12-31", "9999-12-31"],
    ["9999-12-20", "9999-12-30"],
    ["0000-01-01", "0000-01-02"],
    ["0001-01-01", "0001-01-02"],
  ])("400, not 500, for far-off years: %s to %s", async (from, to) => {
    const res = await get(t.slug, day({ from, to }));
    expect(res.status).toBe(400);
    expect(res.cache).toBe("no-store");
    expect(Object.keys(res.body.fieldErrors ?? {}).sort()).toEqual(["from", "to"]);
  });

  it.each([
    "constructor=1",
    "__proto__=1",
    "toString=1",
    "hasOwnProperty=1",
    "__proto__=1&__proto__=2",
  ])("400 Unknown parameter for %s, with the name kept in the JSON", async (extra) => {
    const name = extra.split("=")[0]!;
    const res = await handleAvailability(
      {
        findTenant: (s) => tenantPublicBySlug(app.pool, s),
        withTenant: (id, fn) => app.withTenant(id, fn),
        now: () => NOW,
      },
      t.slug,
      new URL(
        `http://localhost:3200/api/t/${t.slug}/availability?${new URLSearchParams(day())}&${extra}`,
      ),
    );
    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const text = await res.text();
    expect(text).toBe(`{"error":"VALIDATION","fieldErrors":{"${name}":["Unknown parameter."]}}`);
  });

  it("500 with a plain answer if reading the parameters ever throws", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = {
      get searchParams(): URLSearchParams {
        throw new Error("parser broke");
      },
    } as unknown as URL;
    const res = await handleAvailability(
      {
        findTenant: () => Promise.reject(new Error("not reached")),
        withTenant: () => Promise.reject(new Error("not reached")),
        now: () => NOW,
      },
      t.slug,
      broken,
    );
    expect(res.status).toBe(500);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "UNAVAILABLE" });
    spy.mockRestore();
  });

  it("500 with a plain answer when the database fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await handleAvailability(
      {
        findTenant: () => Promise.reject(new Error("connection refused")),
        withTenant: () => Promise.reject(new Error("not reached")),
        now: () => NOW,
      },
      t.slug,
      new URL(`http://localhost:3200/api/t/${t.slug}/availability?${new URLSearchParams(day())}`),
    );
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "UNAVAILABLE" });
    expect(spy).toHaveBeenCalledWith("availability:", "connection refused");
    spy.mockRestore();
  });
});
