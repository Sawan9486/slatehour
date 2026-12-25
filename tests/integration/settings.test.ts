// Against real Postgres as the app role: services and staff saved inside the tenant,
// the plan's staff limit (including two saves racing for the last place), a week of hours and
// breaks replaced whole, and time off that lists the bookings it overlaps before it is saved.
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import { bookings, tenants } from "@/lib/db/schema";
import { listServices, listStaff, saveService, saveStaff } from "@/lib/dashboard/catalog";
import type { ServiceInput, StaffInput } from "@/lib/dashboard/forms";
import { addTimeOff, deleteTimeOff, loadSchedule, replaceWeekly } from "@/lib/dashboard/schedule";
import { adminDb, appDb, createMiniTenant, type MiniTenant } from "./helpers";

let admin: Database;
let app: Database;
let t: MiniTenant;
let other: MiniTenant;
const NOW = new Date("2026-05-20T12:00:00Z");

const service: ServiceInput = {
  name: "Gloss",
  description: "",
  category: "Color",
  durationMin: 45,
  priceCents: 5500,
  depositCents: 0,
  bufferBeforeMin: 0,
  bufferAfterMin: 10,
  active: true,
  sortOrder: 9,
};
const person = (name: string, active = true): StaffInput => ({
  displayName: name,
  credentials: null,
  bio: "",
  initials: name[0]!,
  active,
  sortOrder: 5,
  serviceIds: [],
});

beforeAll(async () => {
  admin = adminDb();
  app = appDb(4);
  // The mini tenant has two active staff (Ava, Bo) and a booking for Ava at 2 June 2026, 15:00 UTC.
  t = await createMiniTenant(admin, `set-${randomUUID().slice(0, 8)}`);
  other = await createMiniTenant(admin, `set-o-${randomUUID().slice(0, 8)}`);
  await admin.withTenant(t.id, (tx) =>
    tx.update(tenants).set({ plan: "studio" }).where(eq(tenants.id, t.id)),
  );
});
afterAll(async () => {
  for (const x of [t, other]) {
    await admin.withTenant(x.id, (tx) => tx.delete(tenants).where(eq(tenants.id, x.id)));
  }
  await app.end();
  await admin.end();
});

describe("services", () => {
  it("adds and edits a service; another business's ID isn't found", async () => {
    const id = await app.withTenant(t.id, (tx) =>
      saveService(tx, { tenantId: t.id, id: null, value: service }),
    );
    expect(id).toBeTruthy();
    await app.withTenant(t.id, (tx) =>
      saveService(tx, {
        tenantId: t.id,
        id,
        value: { ...service, priceCents: 6000, active: false },
      }),
    );
    const list = await app.withTenant(t.id, (tx) => listServices(tx));
    expect(list.find((s) => s.id === id)).toMatchObject({
      priceCents: 6000,
      active: false,
      staffNames: [],
    });
    // The plain service is offered by both active staff.
    expect(list.find((s) => s.id === t.serviceIds.plain)!.staffNames).toEqual(["Ava", "Bo"]);
    const foreign = await app.withTenant(t.id, (tx) =>
      saveService(tx, { tenantId: t.id, id: other.serviceIds.plain, value: service }),
    );
    expect(foreign).toBeNull();
  });
});

describe("staff and the plan limit (F22)", () => {
  it("links services, refuses another business's service, and stops at 5 active on Studio", async () => {
    const add = (value: StaffInput) =>
      app.withTenant(t.id, (tx) => saveStaff(tx, { tenantId: t.id, id: null, value }));
    const cy = await add({ ...person("Cy"), serviceIds: [t.serviceIds.plain] });
    expect(cy.ok).toBe(true);
    const staffList = await app.withTenant(t.id, (tx) => listStaff(tx));
    expect(staffList.find((p) => p.displayName === "Cy")!.serviceIds).toEqual([t.serviceIds.plain]);

    expect(await add({ ...person("Foreign"), serviceIds: [other.serviceIds.plain] })).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });

    // Ava, Bo, Cy active: two more fit, the sixth doesn't. Someone inactive always fits.
    expect((await add(person("Di"))).ok).toBe(true);
    expect((await add(person("Ed"))).ok).toBe(true);
    expect(await add(person("Fay"))).toEqual({ ok: false, code: "PLAN_LIMIT", limit: 5 });
    const gus = await add(person("Gus", false));
    expect(gus.ok).toBe(true);
    // Turning Gus on is the same as adding him; turning Ed off makes room.
    const gusId = (gus as { id: string }).id;
    const turnOn = () =>
      app.withTenant(t.id, (tx) =>
        saveStaff(tx, { tenantId: t.id, id: gusId, value: person("Gus") }),
      );
    expect(await turnOn()).toMatchObject({ ok: false, code: "PLAN_LIMIT" });
    const edId = (await app.withTenant(t.id, (tx) => listStaff(tx))).find(
      (p) => p.displayName === "Ed",
    )!.id;
    await app.withTenant(t.id, (tx) =>
      saveStaff(tx, { tenantId: t.id, id: edId, value: person("Ed", false) }),
    );
    expect((await turnOn()).ok).toBe(true);
    // Editing someone already active never counts twice.
    expect(
      (
        await app.withTenant(t.id, (tx) =>
          saveStaff(tx, { tenantId: t.id, id: gusId, value: person("Gus") }),
        )
      ).ok,
    ).toBe(true);
  });

  it("lets only one of two racing saves take the last place", async () => {
    // Five active now; turn one off so exactly one place is free, then race two adds for it.
    const list = await app.withTenant(t.id, (tx) => listStaff(tx));
    const di = list.find((p) => p.displayName === "Di")!;
    await app.withTenant(t.id, (tx) =>
      saveStaff(tx, { tenantId: t.id, id: di.id, value: person("Di", false) }),
    );
    const results = await Promise.all(
      ["Hal", "Ivy"].map((name) =>
        app.withTenant(t.id, (tx) =>
          saveStaff(tx, { tenantId: t.id, id: null, value: person(name) }),
        ),
      ),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.code === "PLAN_LIMIT")).toHaveLength(1);
  });
});

describe("hours, breaks and time off (F4, F24)", () => {
  it("replaces a week whole and reads it back in order", async () => {
    const ava = t.staffIds[0];
    await app.withTenant(t.id, async (tx) => {
      await replaceWeekly(tx, {
        tenantId: t.id,
        staffId: ava,
        kind: "hours",
        ranges: [
          { weekday: 2, start: "13:00", end: "18:00", label: "" },
          { weekday: 2, start: "09:00", end: "12:00", label: "" },
        ],
      });
      await replaceWeekly(tx, {
        tenantId: t.id,
        staffId: ava,
        kind: "breaks",
        ranges: [{ weekday: 2, start: "10:30", end: "10:45", label: "Coffee" }],
      });
    });
    const s = await app.withTenant(t.id, (tx) => loadSchedule(tx, ava, NOW));
    expect(s!.hours.map((h) => `${h.weekday} ${h.start}-${h.end}`)).toEqual([
      "2 09:00-12:00",
      "2 13:00-18:00",
    ]);
    expect(s!.breaks).toEqual([{ weekday: 2, start: "10:30", end: "10:45", label: "Coffee" }]);
    await app.withTenant(t.id, (tx) =>
      replaceWeekly(tx, { tenantId: t.id, staffId: ava, kind: "breaks", ranges: [] }),
    );
    expect((await app.withTenant(t.id, (tx) => loadSchedule(tx, ava, NOW)))!.breaks).toEqual([]);
  });

  it("lists the bookings time off overlaps and saves only once confirmed; the booking stays", async () => {
    const ava = t.staffIds[0];
    const value = {
      startsAt: new Date("2026-06-02T05:00:00Z"),
      endsAt: new Date("2026-06-03T05:00:00Z"),
      allDay: true,
      reason: "Dentist",
    };
    const first = await app.withTenant(t.id, (tx) =>
      addTimeOff(tx, { tenantId: t.id, staffId: ava, value, confirmed: false }),
    );
    expect(first).toMatchObject({
      ok: false,
      code: "CONFLICTS",
      conflicts: [{ id: t.bookingId, client: "One Client" }],
    });
    expect((await app.withTenant(t.id, (tx) => loadSchedule(tx, ava, NOW)))!.upcoming).toEqual([]);

    const second = await app.withTenant(t.id, (tx) =>
      addTimeOff(tx, { tenantId: t.id, staffId: ava, value, confirmed: true }),
    );
    expect(second).toMatchObject({ ok: true, kept: 1 });
    const [b] = await app.withTenant(t.id, (tx) =>
      tx.select({ status: bookings.status }).from(bookings).where(eq(bookings.id, t.bookingId)),
    );
    expect(b!.status).toBe("confirmed");

    // Bo has nothing that day: no conflict, saved at once.
    const bo = await app.withTenant(t.id, (tx) =>
      addTimeOff(tx, { tenantId: t.id, staffId: t.staffIds[1], value, confirmed: false }),
    );
    expect(bo).toMatchObject({ ok: true, kept: 0 });

    // Removing: only with the right person's ID.
    const id = (second as { id: string }).id;
    expect(
      await app.withTenant(t.id, (tx) => deleteTimeOff(tx, { id, staffId: t.staffIds[1] })),
    ).toBe(false);
    expect(await app.withTenant(t.id, (tx) => deleteTimeOff(tx, { id, staffId: ava }))).toBe(true);
  });

  it("doesn't find another business's staff", async () => {
    expect(await app.withTenant(t.id, (tx) => loadSchedule(tx, other.staffIds[0], NOW))).toBeNull();
  });
});
