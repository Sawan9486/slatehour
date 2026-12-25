// The Today page on a day the business is closed, with a fixed clock, on the demo
// businesses' real opening days (Juniper Row shut on Sunday and Monday, Stonecrop on Sunday).
import type { Database } from "@/lib/db/client";
import { eq } from "drizzle-orm";
import { timeOff, workingHours } from "@/lib/db/schema";
import { seedDemoTenants } from "@/lib/seed/run";
import { stableUuid } from "@/lib/seed/random";
import { tenantFacts } from "@/lib/dashboard/queries";
import { loadToday } from "@/lib/dashboard/today";
import { adminDb, appDb } from "./helpers";

let admin: Database;
let app: Database;
beforeAll(async () => {
  admin = adminDb(1);
  app = appDb(1);
  await seedDemoTenants(admin, "2026-05-12", { appUrl: "http://localhost:3200" });
});
afterAll(async () => {
  await app.end();
  await admin.end();
});

const id = (slug: string) => stableUuid(`${slug}/tenant`);
const OWNER = { role: "owner" as const, staffId: null };
const at = (
  slug: string,
  now: string,
  access: { role: "owner" | "staff"; staffId: string | null } = OWNER,
) =>
  app.withTenant(id(slug), async (tx) =>
    loadToday(tx, { access, tenant: await tenantFacts(tx, id(slug)), now: new Date(now) }),
  );
const booked = (v: Awaited<ReturnType<typeof at>>) =>
  v.data.view.columns.reduce((n, c) => n + c.bookings.length, 0);

// The seed is for Tuesday 12 May 2026.
describe("loadToday", () => {
  it("shows today on an open day, whatever the hour", async () => {
    for (const now of ["2026-05-14T06:00:00Z", "2026-05-14T16:05:00Z", "2026-05-15T04:30:00Z"]) {
      const v = await at("juniper-row", now);
      expect(v).toMatchObject({ closed: false, today: "2026-05-14", shown: "2026-05-14" });
    }
    expect((await at("juniper-row", "2026-05-14T16:05:00Z")).data.view.nowMin).toBe(11 * 60 + 5);
  });

  it.each([
    ["juniper-row", "Sunday", "2026-05-17T16:00:00Z", "2026-05-17", "2026-05-19"],
    ["juniper-row", "Monday", "2026-05-18T16:00:00Z", "2026-05-18", "2026-05-19"],
    // Still Sunday in Austin when it is Monday in London.
    ["juniper-row", "late Sunday", "2026-05-18T03:00:00Z", "2026-05-17", "2026-05-19"],
    ["stonecrop", "Sunday", "2026-05-17T18:00:00Z", "2026-05-17", "2026-05-18"],
  ])("%s on a %s shows the next open day, dated and full", async (slug, _d, now, today, shown) => {
    const v = await at(slug, now);
    expect(v).toMatchObject({ closed: true, today, shown });
    expect(v.data.dates).toEqual([shown]);
    expect(booked(v)).toBeGreaterThan(5);
    expect(v.summary.counts).toMatch(/^\d+ bookings/);
    // No "now" line on a day that isn't today, and today is still today for new bookings.
    expect(v.data.view.nowMin).toBeNull();
    expect(v.data.today).toBe(today);
  });

  it("Stonecrop on a Monday is open, though the salon isn't", async () => {
    expect(await at("stonecrop", "2026-05-18T18:00:00Z")).toMatchObject({ closed: false });
  });

  it("shows a staff member their own next working day, and only their column", async () => {
    const marisol = stableUuid("juniper-row/staff/marisol");
    const v = await at("juniper-row", "2026-05-17T16:00:00Z", { role: "staff", staffId: marisol });
    expect(v.closed).toBe(true);
    expect(v.data.view.columns.map((c) => c.id)).toEqual([marisol]);
    expect(v.data.view.columns[0]!.working.length).toBeGreaterThan(0);
  });

  it("counts a day everyone has off as closed, and gives up politely when nobody works", async () => {
    const t = id("juniper-row");
    await admin
      .withTenant(t, async (tx) => {
        const people = await tx.selectDistinct({ id: workingHours.staffId }).from(workingHours);
        // Wednesday 3 June: nothing seeded that day may stand, so use a day past the seed.
        await tx.insert(timeOff).values(
          people.map((p) => ({
            tenantId: t,
            staffId: p.id,
            startsAt: new Date("2026-07-01T05:00:00Z"),
            endsAt: new Date("2026-07-02T05:00:00Z"),
            allDay: true,
            reason: "Holiday",
          })),
        );
        const tenant = await tenantFacts(tx, t);
        const now = new Date("2026-07-01T16:00:00Z");
        expect(await loadToday(tx, { access: OWNER, tenant, now })).toMatchObject({
          closed: true,
          shown: "2026-07-02",
        });
        await tx.delete(workingHours).where(eq(workingHours.tenantId, t));
        expect(await loadToday(tx, { access: OWNER, tenant, now })).toMatchObject({
          closed: false,
          shown: "2026-07-01",
        });
        throw new Error("undo");
      })
      .catch((e: Error) => {
        if (e.message !== "undo") throw e;
      });
  });
});
