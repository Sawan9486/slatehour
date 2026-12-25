// The booking home's loader against real Postgres, as the app role: only this tenant's rows, no
// inactive services, no services that no active staff member does, no inactive staff (PRD F3.4,
// F3.5), opening hours from the staff's working hours.
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import { services, staff, tenants, workingHours } from "@/lib/db/schema";
import { loadBookingHome } from "@/lib/public/home";
import { adminDb, appDb, createMiniTenant, type MiniTenant } from "./helpers";

let admin: Database;
let app: Database;
let t: MiniTenant;
let other: MiniTenant;

beforeAll(async () => {
  admin = adminDb();
  app = appDb();
  const suffix = randomUUID().slice(0, 8);
  t = await createMiniTenant(admin, `home-${suffix}`);
  other = await createMiniTenant(admin, `home-other-${suffix}`);
  await admin.withTenant(t.id, (tx) =>
    tx.insert(workingHours).values([
      {
        tenantId: t.id,
        staffId: t.staffIds[0],
        weekday: 2,
        startLocal: "09:00",
        endLocal: "13:00",
      },
      {
        tenantId: t.id,
        staffId: t.staffIds[1],
        weekday: 2,
        startLocal: "12:00",
        endLocal: "17:00",
      },
    ]),
  );
});

afterAll(async () => {
  for (const id of [t.id, other.id]) {
    await admin.withTenant(id, (tx) => tx.delete(tenants).where(eq(tenants.id, id)));
  }
  await app.end();
  await admin.end();
});

it("lists this tenant's active services and staff, with merged opening hours", async () => {
  const home = await app.withTenant(t.id, (tx) => loadBookingHome(tx, t.id, new Date()));
  expect(home?.services.map((s) => s.id).sort()).toEqual(
    [t.serviceIds.plain, t.serviceIds.deposit].sort(),
  );
  expect(home?.staff.map((s) => s.id).sort()).toEqual([...t.staffIds].sort());
  expect(home?.hours[1]).toEqual({
    weekday: 2,
    name: "Tuesday",
    ranges: [{ start: "09:00", end: "17:00" }],
  });
  // Another tenant's ID reads as nothing at all.
  expect(await app.withTenant(t.id, (tx) => loadBookingHome(tx, other.id, new Date()))).toBeNull();
});

it("hides inactive services, inactive staff, and services nobody active does", async () => {
  await admin.withTenant(t.id, async (tx) => {
    await tx.update(services).set({ active: false }).where(eq(services.id, t.serviceIds.plain));
    await tx.update(staff).set({ active: false }).where(eq(staff.tenantId, t.id));
  });
  try {
    const home = await app.withTenant(t.id, (tx) => loadBookingHome(tx, t.id, new Date()));
    expect(home?.services).toEqual([]);
    expect(home?.staff).toEqual([]);
    expect(home?.hours.every((d) => d.ranges.length === 0)).toBe(true);
  } finally {
    await admin.withTenant(t.id, async (tx) => {
      await tx.update(services).set({ active: true }).where(eq(services.id, t.serviceIds.plain));
      await tx.update(staff).set({ active: true }).where(eq(staff.tenantId, t.id));
    });
  }
});
