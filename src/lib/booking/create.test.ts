// @vitest-environment node
import { HOLD_MINUTES, isExclusionViolation, planBooking, type PlanInput } from "./create";

const service = {
  id: "svc",
  durationMin: 180,
  priceCents: 24500,
  depositCents: 6000,
  bufferBeforeMin: 10,
  bufferAfterMin: 15,
  active: true,
};
const now = new Date("2026-05-12T16:20:00Z");
const start = new Date("2026-05-14T15:30:00Z");
const base: PlanInput = {
  tenantId: "t",
  service,
  staffId: "staff",
  staffServiceIds: new Set(["svc"]),
  clientId: "client",
  start,
  status: { kind: "new" },
  now,
  source: "public",
  manageTokenHash: Buffer.alloc(32),
};

describe("planBooking", () => {
  it("copies price, deposit and buffers from the service and computes the block", () => {
    const r = planBooking(base);
    if (!r.ok) throw new Error(r.code);
    expect(r.row).toMatchObject({
      priceCents: 24500,
      depositCents: 6000,
      bufferBeforeMin: 10,
      bufferAfterMin: 15,
      startAt: start,
      endAt: new Date("2026-05-14T18:30:00Z"),
      blockStartAt: new Date("2026-05-14T15:20:00Z"),
      blockEndAt: new Date("2026-05-14T18:45:00Z"),
    });
  });

  it("a new booking with a deposit is held for 30 minutes", () => {
    const r = planBooking(base);
    if (!r.ok) throw new Error(r.code);
    expect(r.row.status).toBe("pending_payment");
    expect(r.row.depositStatus).toBe("pending");
    expect(HOLD_MINUTES).toBe(30);
    expect(r.row.holdExpiresAt).toEqual(new Date("2026-05-12T16:50:00Z"));
  });

  it("a new booking without a deposit is confirmed at once", () => {
    const r = planBooking({ ...base, service: { ...service, depositCents: 0 } });
    if (!r.ok) throw new Error(r.code);
    expect(r.row).toMatchObject({
      status: "confirmed",
      depositStatus: "none",
      holdExpiresAt: null,
    });
  });

  it("refuses staff who don't do the service, and inactive services", () => {
    expect(planBooking({ ...base, staffServiceIds: new Set(["other"]) })).toEqual({
      ok: false,
      code: "STAFF_DOESNT_DO_SERVICE",
    });
    expect(planBooking({ ...base, service: { ...service, active: false } })).toEqual({
      ok: false,
      code: "SERVICE_INACTIVE",
    });
  });

  it("a fixed status needs a deposit status that fits it", () => {
    const fixed = (status: "completed" | "canceled" | "no_show", depositStatus: string) =>
      planBooking({
        ...base,
        status: { kind: "fixed", status, depositStatus: depositStatus as "paid" },
      });
    expect(fixed("completed", "paid").ok).toBe(true);
    expect(fixed("completed", "refunded")).toEqual({ ok: false, code: "DEPOSIT_MISMATCH" });
    expect(fixed("no_show", "forfeited").ok).toBe(true);
    expect(fixed("canceled", "refunded").ok).toBe(true);
    const noDeposit = planBooking({
      ...base,
      service: { ...service, depositCents: 0 },
      status: { kind: "fixed", status: "completed", depositStatus: "paid" },
    });
    expect(noDeposit).toEqual({ ok: false, code: "DEPOSIT_MISMATCH" });
  });

  it("a canceled booking records when and by whom", () => {
    const at = new Date("2026-05-10T12:00:00Z");
    const r = planBooking({
      ...base,
      createdAt: new Date("2026-05-01T12:00:00Z"),
      status: {
        kind: "fixed",
        status: "canceled",
        depositStatus: "refunded",
        canceled: { at, by: "client" },
      },
    });
    if (!r.ok) throw new Error(r.code);
    expect(r.row).toMatchObject({ canceledAt: at, canceledBy: "client", updatedAt: at });
  });

  it("a hold needs a deposit service", () => {
    const holdExpiresAt = new Date("2026-05-12T16:50:00Z");
    expect(
      planBooking({
        ...base,
        service: { ...service, depositCents: 0 },
        status: { kind: "hold", holdExpiresAt },
      }),
    ).toEqual({ ok: false, code: "DEPOSIT_MISMATCH" });
    const r = planBooking({ ...base, status: { kind: "hold", holdExpiresAt } });
    expect(r.ok && r.row.holdExpiresAt).toEqual(holdExpiresAt);
  });
});

describe("isExclusionViolation", () => {
  it("finds 23P01 directly or under a wrapper", () => {
    expect(isExclusionViolation({ code: "23P01" })).toBe(true);
    expect(isExclusionViolation(new Error("x", { cause: { code: "23P01" } }))).toBe(true);
    expect(isExclusionViolation(new Error("x", { cause: { code: "23505" } }))).toBe(false);
    expect(isExclusionViolation(null)).toBe(false);
  });
});

describe("deposit_not_taken", () => {
  it("confirms a deposit service at once with the deposit still owed, never paid", () => {
    const r = planBooking({ ...base, status: { kind: "deposit_not_taken" } });
    expect(r.ok && r.row).toMatchObject({
      status: "confirmed",
      depositStatus: "pending",
      depositCents: 6000,
      holdExpiresAt: null,
    });
  });

  it("is plain confirmed for a service without a deposit", () => {
    const r = planBooking({
      ...base,
      service: { ...service, depositCents: 0 },
      status: { kind: "deposit_not_taken" },
    });
    expect(r.ok && r.row).toMatchObject({ status: "confirmed", depositStatus: "none" });
  });
});
