// Fixture Studio (DEMO_DATA.md section 4): tests only, never seeded by `pnpm seed`. Twenty March
// 2026 bookings with known totals, for the stats tests:
//   15 completed (5 × A, 10 × B), service revenue $1,300; 2 no-shows (1 A, 1 B);
//   3 canceled (1 B inside policy, refunded; 1 B late, forfeited; 1 A late).
//   Bookings metric 17, no-show rate 2/17, cancellations 3.
//   Deposits: 13 paid × $20 = $260, $20 refunded, $240 net.

import { planBooking, type NewBookingRow, type StatusChoice } from "@/lib/booking/create";
import { addDays, addMinutes, localToUtc } from "@/lib/dates";
import { FIXTURE } from "./data";
import type { SeedRows } from "./generate";
import { stableUuid } from "./random";

const id = (kind: string, key: string | number) => stableUuid(`fixture/${kind}/${key}`);

export function generateFixtureSeed(tokenHash: () => Buffer): SeedRows {
  const tenantId = stableUuid("fixture/tenant");
  const zone = FIXTURE.timezone;
  const setupAt = new Date("2026-01-05T15:00:00Z");
  const staffIds = [id("staff", "avery"), id("staff", "blake")];
  const a = {
    id: id("service", "a"),
    durationMin: 45,
    priceCents: 6000,
    depositCents: 0,
    bufferBeforeMin: 0,
    bufferAfterMin: 0,
    active: true,
  };
  const b = {
    id: id("service", "b"),
    durationMin: 60,
    priceCents: 10000,
    depositCents: 2000,
    bufferBeforeMin: 0,
    bufferAfterMin: 0,
    active: true,
  };
  const clientIds = [0, 1, 2, 3].map((i) => id("client", i));

  type Spec = { service: typeof a; status: StatusChoice };
  const done = (service: typeof a): Spec => ({
    service,
    status: {
      kind: "fixed",
      status: "completed",
      depositStatus: service.depositCents ? "paid" : "none",
    },
  });
  const noShow = (service: typeof a): Spec => ({
    service,
    status: {
      kind: "fixed",
      status: "no_show",
      depositStatus: service.depositCents ? "forfeited" : "none",
    },
  });
  const canceled = (service: typeof a, inPolicy: boolean): Spec => ({
    service,
    status: {
      kind: "fixed",
      status: "canceled",
      depositStatus: service.depositCents ? (inPolicy ? "refunded" : "forfeited") : "none",
      canceled: { at: new Date(0), by: "client" }, // set per booking below
    },
  });
  const specs: Spec[] = [
    ...Array.from({ length: 5 }, () => done(a)),
    ...Array.from({ length: 10 }, () => done(b)),
    noShow(a),
    noShow(b),
    canceled(b, true),
    canceled(b, false),
    canceled(a, false),
  ];

  // One booking per weekday from Monday 2 March, at 10:00 Chicago, alternating staff.
  const bookings: NewBookingRow[] = [];
  let day = "2026-03-02";
  specs.forEach((spec, i) => {
    while ([6, 7].includes(new Date(`${day}T12:00:00Z`).getUTCDay() || 7)) day = addDays(day, 1);
    const start = localToUtc(day, "10:00", zone)!;
    const createdAt = addMinutes(start, -7 * 24 * 60);
    let status = spec.status;
    if (status.kind === "fixed" && status.status === "canceled") {
      const inPolicy = status.depositStatus === "refunded";
      status = {
        ...status,
        canceled: { at: addMinutes(start, inPolicy ? -3 * 24 * 60 : -2 * 60), by: "client" },
      };
    }
    const plan = planBooking({
      id: id("booking", i),
      tenantId,
      service: spec.service,
      staffId: staffIds[i % 2]!,
      staffServiceIds: new Set([a.id, b.id]),
      clientId: clientIds[i % 4]!,
      start,
      status,
      now: new Date("2026-04-01T12:00:00Z"),
      source: "public",
      manageTokenHash: tokenHash(),
      createdAt,
    });
    if (!plan.ok) throw new Error(plan.code);
    bookings.push(plan.row);
    day = addDays(day, 1);
  });

  return {
    tenant: {
      id: tenantId,
      slug: FIXTURE.slug,
      name: FIXTURE.name,
      timezone: zone,
      address: {
        line1: "1 Fixture Lane",
        city: "Austin",
        region: "TX",
        postal: "78702",
        country: "US",
      },
      accentHex: FIXTURE.accentHex,
      plan: "studio",
      subscriptionStatus: "active",
      isDemo: true,
      createdAt: setupAt,
      updatedAt: setupAt,
    },
    staff: [
      {
        id: staffIds[0],
        tenantId,
        displayName: "Avery",
        initials: "A",
        sortOrder: 0,
        createdAt: setupAt,
      },
      {
        id: staffIds[1],
        tenantId,
        displayName: "Blake",
        initials: "B",
        sortOrder: 1,
        createdAt: setupAt,
      },
    ],
    services: [
      { ...a, tenantId, name: "Service A", category: "Fixture", sortOrder: 0, createdAt: setupAt },
      { ...b, tenantId, name: "Service B", category: "Fixture", sortOrder: 1, createdAt: setupAt },
    ],
    staffServices: staffIds.flatMap((s) => [
      { tenantId, staffId: s, serviceId: a.id },
      { tenantId, staffId: s, serviceId: b.id },
    ]),
    workingHours: staffIds.flatMap((s, si) =>
      [1, 2, 3, 4, 5].map((weekday) => ({
        id: id("hours", `${si}-${weekday}`),
        tenantId,
        staffId: s,
        weekday,
        startLocal: "09:00",
        endLocal: "17:00",
      })),
    ),
    breaks: [],
    timeOff: [],
    clients: clientIds.map((cid, i) => ({
      id: cid,
      tenantId,
      email: `fixture.client${i + 1}@example.com`,
      firstName: "Fixture",
      lastName: `Client ${i + 1}`,
      createdAt: setupAt,
    })),
    memberships: [],
    bookings,
    events: [],
  };
}
