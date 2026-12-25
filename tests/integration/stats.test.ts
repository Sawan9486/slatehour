// PRD F15.6: the Stats queries against Fixture Studio (DEMO_DATA.md section 4),
// as the app role inside the tenant, give exactly the documented numbers.
import { eq } from "drizzle-orm";
import { unusableTokenHash } from "@/lib/booking/tokens";
import type { Database } from "@/lib/db/client";
import { tenants } from "@/lib/db/schema";
import { generateFixtureSeed } from "@/lib/seed/fixture";
import { writeTenantSeed } from "@/lib/seed/run";
import { periodFor } from "@/lib/stats/period";
import { periodStats, periodTotals } from "@/lib/stats/queries";
import { adminDb, appDb, createMiniTenant, type MiniTenant } from "./helpers";

let admin: Database;
let app: Database;
let other: MiniTenant;
const fixture = generateFixtureSeed(unusableTokenHash);
const id = fixture.tenant.id!;
const zone = "America/Chicago";
const MARCH = { zone, from: "2026-03-01", to: "2026-03-31" };

beforeAll(async () => {
  admin = adminDb();
  app = appDb(2);
  await writeTenantSeed(admin, fixture);
  other = await createMiniTenant(admin, `stats-o-${Date.now().toString(36)}`);
});
afterAll(async () => {
  for (const t of [id, other.id])
    await admin.withTenant(t, (tx) => tx.delete(tenants).where(eq(tenants.id, t)));
  await app.end();
  await admin.end();
});

describe("Fixture Studio, March 2026", () => {
  it("gives the documented totals", async () => {
    const t = await app.withTenant(id, (tx) => periodTotals(tx, MARCH));
    expect(t).toEqual({
      bookings: 17,
      completed: 15,
      noShows: 2,
      cancellations: 3,
      revenueCents: 130_000,
      depositsPaidCents: 26_000,
      depositsRefundedCents: 2_000,
      depositsNetCents: 24_000,
      noShowRate: 2 / 17,
    });
    expect((t.noShowRate! * 100).toFixed(1)).toBe("11.8");
  });

  it("splits revenue by service and by staff, and counts bookings per day", async () => {
    const s = await app.withTenant(id, (tx) => periodStats(tx, MARCH));
    expect(s.byService.map((r) => [r.name, r.bookings, r.completed, r.revenueCents])).toEqual([
      ["Service B", 11, 10, 100_000],
      ["Service A", 6, 5, 30_000],
    ]);
    expect(s.byStaff.reduce((sum, r) => sum + r.revenueCents, 0)).toBe(130_000);
    expect(s.byStaff.reduce((sum, r) => sum + r.bookings, 0)).toBe(17);
    expect(s.perDay).toHaveLength(31);
    expect(s.perDay[0]!.date).toBe("2026-03-01");
    expect(s.perDay.reduce((sum, d) => sum + d.bookings, 0)).toBe(17);
  });

  it("has nothing in February to compare with, and a month period finds the same numbers", async () => {
    const p = periodFor({ period: "month" }, "2026-03-20");
    expect(p.previous).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    const feb = await app.withTenant(id, (tx) => periodTotals(tx, { zone, ...p.previous }));
    expect(feb).toMatchObject({ bookings: 0, revenueCents: 0, noShowRate: null });
    const march = await app.withTenant(id, (tx) =>
      periodTotals(tx, { zone, from: p.from, to: p.to }),
    );
    expect(march.bookings).toBe(17);
  });

  it("never counts another business's bookings", async () => {
    const t = await app.withTenant(other.id, (tx) => periodTotals(tx, MARCH));
    expect(t.revenueCents).toBe(0);
    const wide = await app.withTenant(other.id, (tx) =>
      periodTotals(tx, { zone, from: "2025-01-01", to: "2027-12-31" }),
    );
    // The mini tenant has its own single booking, and only that.
    expect(wide.bookings + wide.cancellations).toBe(1);
  });
});
