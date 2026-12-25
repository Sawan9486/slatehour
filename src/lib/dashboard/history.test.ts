import { describe, expect, it } from "vitest";
import { actorLabel, describeEvent, eventReference, type HistoryContext } from "./history";
import { mergeHistory, parseBookingFilter, type HistoryEntry } from "./bookings";

const ctx: HistoryContext = {
  zone: "America/Chicago",
  staffNames: { s2: "Marisol" },
  depositCents: 6000,
};
const plain = (s: string) => s.replace(/ /g, " ");

describe("describeEvent", () => {
  it("says how a booking was made", () => {
    expect(describeEvent("created", "client", { status: "confirmed" }, ctx)).toBe(
      "Booked online and confirmed.",
    );
    expect(describeEvent("created", "client", { status: "pending_payment" }, ctx)).toBe(
      "Booked online, held for the $60 deposit.",
    );
    expect(
      describeEvent("created", "owner", { status: "confirmed", deposit: "not_taken" }, ctx),
    ).toBe("Booked in the dashboard and confirmed; the $60 deposit wasn't taken.");
  });

  it("gives a reschedule's times in the tenant's zone and the new person", () => {
    const line = describeEvent(
      "rescheduled",
      "client",
      { from: "2026-05-12T15:00:00Z", to: "2026-05-13T19:30:00Z", staffFrom: "s1", staffTo: "s2" },
      ctx,
    );
    expect(plain(line)).toBe(
      "Moved from Tue, May 12 at 10:00 AM to Wed, May 13 at 2:30 PM, with Marisol.",
    );
  });

  it("names what happened to the deposit on a cancel or no-show", () => {
    expect(describeEvent("canceled", "client", { depositStatus: "refund_due" }, ctx)).toBe(
      "Canceled; the $60 deposit is due back.",
    );
    expect(
      describeEvent("canceled", "owner", { inPolicy: false, depositStatus: "forfeited" }, ctx),
    ).toBe("Canceled; the $60 deposit is kept.");
    expect(describeEvent("canceled", "owner", { inPolicy: false }, ctx)).toBe(
      "Canceled inside the cancellation window.",
    );
    expect(describeEvent("no_show", "staff", { depositStatus: "forfeited" }, ctx)).toBe(
      "Marked no-show; the $60 deposit is kept.",
    );
    expect(describeEvent("no_show", "staff", {}, { ...ctx, depositCents: 0 })).toBe(
      "Marked no-show.",
    );
  });

  it("covers payments and refunds, and reads unknown types as words", () => {
    expect(describeEvent("deposit_paid", "system", {}, ctx)).toBe("The $60 deposit was paid.");
    expect(describeEvent("refund_processed", "system", {}, { ...ctx, depositCents: 0 })).toBe(
      "The deposit was refunded.",
    );
    expect(describeEvent("refund_request_failed", "system", {}, ctx)).toMatch(/try again/);
    expect(describeEvent("something_new", "system", {}, ctx)).toBe("Something new.");
  });

  it("labels the actor and finds a Razorpay reference", () => {
    expect(actorLabel("client")).toBe("By the client");
    expect(actorLabel("system")).toBe("Automatic");
    expect(eventReference({ paymentId: "pay_123" })).toBe("pay_123");
    expect(eventReference({ inPolicy: true })).toBeNull();
  });
});

describe("parseBookingFilter", () => {
  it("starts today by default, and an emptied From means no lower bound", () => {
    expect(parseBookingFilter({}, "2026-05-12")).toEqual({
      from: "2026-05-12",
      to: null,
      status: null,
      staffId: null,
      q: null,
      page: 1,
    });
    expect(parseBookingFilter({ from: "" }, "2026-05-12").from).toBeNull();
  });

  it("drops malformed values instead of failing", () => {
    const f = parseBookingFilter(
      { from: "2026-02-30", to: "soon", status: "lost", staff: "x", page: "-3", q: "  " },
      "2026-05-12",
    );
    expect(f).toEqual({ from: null, to: null, status: null, staffId: null, q: null, page: 1 });
  });

  it("keeps good values", () => {
    const f = parseBookingFilter(
      {
        from: "2026-05-01",
        to: "2026-05-31",
        status: "no_show",
        staff: "0b6c2b62-6a43-4f7e-9d0f-3f1f1c1a2b3c",
        q: " ortiz ",
        page: "3",
      },
      "2026-05-12",
    );
    expect(f).toEqual({
      from: "2026-05-01",
      to: "2026-05-31",
      status: "no_show",
      staffId: "0b6c2b62-6a43-4f7e-9d0f-3f1f1c1a2b3c",
      q: "ortiz",
      page: 3,
    });
  });
});

describe("mergeHistory", () => {
  it("orders by time, an event before its own email on a tie", () => {
    const at = "2026-05-12T15:00:00.000Z";
    const events: HistoryEntry[] = [
      { kind: "event", at, actor: "client", type: "canceled", data: {} },
      { kind: "event", at: "2026-05-01T10:00:00.000Z", actor: "client", type: "created", data: {} },
    ];
    const emails: HistoryEntry[] = [
      { kind: "email", at, emailId: "e2", emailKind: "canceled", toName: "Lena" },
      {
        kind: "email",
        at: "2026-05-01T10:00:00.000Z",
        emailId: "e1",
        emailKind: "confirmed",
        toName: "Lena",
      },
    ];
    expect(
      mergeHistory(events, emails).map((h) => (h.kind === "event" ? h.type : h.emailKind)),
    ).toEqual(["created", "confirmed", "canceled", "canceled"]);
    expect(mergeHistory(events, emails)[2]!.kind).toBe("event");
  });
});
