// The time picker's loader as the app role: the same slots the availability API gives for
// "anyone", staff with no time in the 14 days flagged, and null (a 404) for a service that isn't
// bookable here.
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import { services, tenants, workingHours } from "@/lib/db/schema";
import { loadTimePicker } from "@/lib/public/time-picker";
import { adminDb, appDb, createMiniTenant, type MiniTenant } from "./helpers";

const NOW = new Date("2026-06-01T12:00:00Z"); // Monday 07:00 in Chicago
let admin: Database;
let app: Database;
let t: MiniTenant;
let other: MiniTenant;

beforeAll(async () => {
  admin = adminDb();
  app = appDb();
  const suffix = randomUUID().slice(0, 8);
  t = await createMiniTenant(admin, `picker-${suffix}`);
  other = await createMiniTenant(admin, `picker-other-${suffix}`);
  // Only Ava works (Tuesdays 9 to 12); Bo has no hours at all.
  await admin.withTenant(t.id, (tx) =>
    tx.insert(workingHours).values({
      tenantId: t.id,
      staffId: t.staffIds[0],
      weekday: 2,
      startLocal: "09:00",
      endLocal: "12:00",
    }),
  );
});

afterAll(async () => {
  for (const id of [t.id, other.id]) {
    await admin.withTenant(id, (tx) => tx.delete(tenants).where(eq(tenants.id, id)));
  }
  await app.end();
  await admin.end();
});

it("gives 14 days from today, anyone's slots, and flags staff without times", async () => {
  const data = await app.withTenant(t.id, (tx) =>
    loadTimePicker(tx, t.id, t.serviceIds.plain, NOW),
  );
  expect(data?.days.map((d) => d.iso)).toHaveLength(14);
  expect(data?.days[0]).toMatchObject({ iso: "2026-06-01", today: true, weekdayLong: "Monday" });
  expect(data?.staffWithoutTimes).toEqual([t.staffIds[1]]);
  expect(data?.slots.length).toBeGreaterThan(0);
  expect(new Set(data?.slots.map((s) => s.staffId))).toEqual(new Set([t.staffIds[0]]));
});

it("is null for another tenant's service, a missing one, or an inactive one", async () => {
  const load = (serviceId: string) =>
    app.withTenant(t.id, (tx) => loadTimePicker(tx, t.id, serviceId, NOW));
  expect(await load(other.serviceIds.plain)).toBeNull();
  expect(await load(randomUUID())).toBeNull();
  await admin.withTenant(t.id, (tx) =>
    tx.update(services).set({ active: false }).where(eq(services.id, t.serviceIds.plain)),
  );
  try {
    expect(await load(t.serviceIds.plain)).toBeNull();
  } finally {
    await admin.withTenant(t.id, (tx) =>
      tx.update(services).set({ active: true }).where(eq(services.id, t.serviceIds.plain)),
    );
  }
});
