import { randomUUID } from "node:crypto";
import { createDatabase, type Database, type Tx } from "@/lib/db/client";
import { eq } from "drizzle-orm";
import {
  bookings,
  clients,
  services,
  staff,
  staffServices,
  tenants,
  workingHours,
} from "@/lib/db/schema";
import { planBooking } from "@/lib/booking/create";
import { unusableTokenHash } from "@/lib/booking/tokens";
import { testDatabaseUrls } from "../test-database";

export function adminDb(max = 2): Database {
  return createDatabase(testDatabaseUrls().adminUrl, { max });
}

export function appDb(max = 4): Database {
  return createDatabase(testDatabaseUrls().appUrl, { max });
}

/** The Postgres error code under Drizzle's wrapper. */
export function pgCode(error: unknown): string | undefined {
  for (let e: unknown = error, i = 0; e && i < 4; i += 1) {
    if (typeof e === "object" && "code" in e && typeof e.code === "string") return e.code;
    e = typeof e === "object" && "cause" in e ? e.cause : undefined;
  }
  return undefined;
}

export async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
  } catch (error) {
    return pgCode(error) ?? "no-code";
  }
  return undefined;
}

export type MiniTenant = {
  id: string;
  slug: string;
  staffIds: [string, string];
  serviceIds: { plain: string; deposit: string };
  clientIds: [string, string];
  bookingId: string;
  tokenHash: Buffer;
};

export const plainService = {
  durationMin: 45,
  priceCents: 6000,
  depositCents: 0,
  bufferBeforeMin: 0,
  bufferAfterMin: 15,
};

/** A small tenant written as the owner, inside withTenant like the seed. */
export async function createMiniTenant(
  admin: Database,
  slug: string,
  bookingStart = new Date("2026-06-02T15:00:00Z"),
  /** Studio unless a test is about the plan: Starter takes no deposits. */
  plan: "starter" | "studio" | "practice" = "studio",
): Promise<MiniTenant> {
  const id = randomUUID();
  const staffIds: [string, string] = [randomUUID(), randomUUID()];
  const serviceIds = { plain: randomUUID(), deposit: randomUUID() };
  const clientIds: [string, string] = [randomUUID(), randomUUID()];
  const tokenHash = unusableTokenHash();
  let bookingId = "";

  await admin.withTenant(id, async (tx) => {
    await tx.insert(tenants).values({
      id,
      slug,
      plan,
      name: `Tenant ${slug}`,
      timezone: "America/Chicago",
      address: {
        line1: "1 Test Street",
        city: "Austin",
        region: "TX",
        postal: "78702",
        country: "US",
      },
      intro: "A test tenant.",
      accentHex: "#0f6e6a",
    });
    await tx.insert(staff).values([
      { id: staffIds[0], tenantId: id, displayName: "Ava", initials: "A" },
      { id: staffIds[1], tenantId: id, displayName: "Bo", initials: "B" },
    ]);
    await tx.insert(services).values([
      { id: serviceIds.plain, tenantId: id, name: "Plain", category: "Test", ...plainService },
      {
        id: serviceIds.deposit,
        tenantId: id,
        name: "With deposit",
        category: "Test",
        durationMin: 60,
        priceCents: 10000,
        depositCents: 2000,
      },
    ]);
    await tx.insert(staffServices).values(
      staffIds.flatMap((s) => [
        { tenantId: id, staffId: s, serviceId: serviceIds.plain },
        { tenantId: id, staffId: s, serviceId: serviceIds.deposit },
      ]),
    );
    await tx.insert(clients).values([
      {
        id: clientIds[0],
        tenantId: id,
        email: `one@${slug}.example.com`,
        firstName: "One",
        lastName: "Client",
      },
      {
        id: clientIds[1],
        tenantId: id,
        email: `two@${slug}.example.com`,
        firstName: "Two",
        lastName: "Client",
      },
    ]);
    bookingId = await insertBooking(tx, {
      tenantId: id,
      staffId: staffIds[0],
      serviceId: serviceIds.plain,
      clientId: clientIds[0],
      start: bookingStart,
      tokenHash,
    });
  });
  return { id, slug, staffIds, serviceIds, clientIds, bookingId, tokenHash };
}

export async function insertBooking(
  tx: Tx,
  b: {
    tenantId: string;
    staffId: string;
    serviceId: string;
    clientId: string;
    start: Date;
    status?: "confirmed" | "canceled" | "expired" | "completed" | "no_show";
    tokenHash?: Buffer;
    service?: typeof plainService;
  },
): Promise<string> {
  const id = randomUUID();
  const status = b.status ?? "confirmed";
  const plan = planBooking({
    id,
    tenantId: b.tenantId,
    service: { id: b.serviceId, active: true, ...(b.service ?? plainService) },
    staffId: b.staffId,
    staffServiceIds: new Set([b.serviceId]),
    clientId: b.clientId,
    start: b.start,
    status: { kind: "fixed", status, depositStatus: "none" },
    now: new Date("2026-05-01T12:00:00Z"),
    source: "dashboard",
    manageTokenHash: b.tokenHash ?? unusableTokenHash(),
  });
  if (!plan.ok) throw new Error(plan.code);
  await tx.insert(bookings).values(plan.row);
  return id;
}

/**
 * Both staff work 00:00 to 23:45 every day and the tenant needs no notice, so the availability
 * recheck in createBooking only refuses what other bookings, breaks or time off take.
 */
export async function openAllHours(admin: Database, t: MiniTenant): Promise<void> {
  await admin.withTenant(t.id, async (tx) => {
    await tx
      .update(tenants)
      .set({ minNoticeMinutes: 0, horizonDays: 365 })
      .where(eq(tenants.id, t.id));
    await tx.insert(workingHours).values(
      t.staffIds.flatMap((staffId) =>
        [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
          tenantId: t.id,
          staffId,
          weekday,
          startLocal: "00:00",
          endLocal: "23:45",
        })),
      ),
    );
  });
}
