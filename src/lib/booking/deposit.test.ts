// @vitest-environment node
import { depositNote, newPublicBookingStatus, REFUND_TIME } from "./deposit";

describe("deposits", () => {
  it("hold the slot for payment when Razorpay is configured, else confirm without money", () => {
    expect(newPublicBookingStatus(true)).toEqual({ kind: "new" });
    expect(newPublicBookingStatus(false)).toEqual({ kind: "deposit_not_taken" });
  });

  it("have one sentence per state, and never say paid unless it is", () => {
    expect(depositNote(0, "none")).toBeNull();
    expect(depositNote(3000, "paid")).toBe("Your $30 deposit is paid.");
    expect(depositNote(3000, "pending", "pending_payment")).toBeNull();
    expect(depositNote(3000, "pending")).toMatch(/^No deposit was taken\. Online deposits/);
    expect(depositNote(3000, "pending", "completed")).toMatch(/^No deposit was taken\. Online/);
    expect(depositNote(3000, "pending", "canceled")).toBe(
      "No deposit was taken, so there is nothing to refund.",
    );
    expect(depositNote(3000, "pending", "expired")).toBe(
      "No deposit was taken, so there is nothing to refund.",
    );
    for (const s of ["refund_due", "refunded"] as const) {
      expect(depositNote(6000, s, "canceled")).toBe(
        `We're refunding your $60 deposit in full. It reaches your card in ${REFUND_TIME}.`,
      );
    }
    expect(depositNote(3000, "forfeited", "canceled")).toBe(
      "The $30 deposit was kept, as the cancellation policy says.",
    );
    for (const s of ["paid", "refund_due", "refunded", "forfeited"]) {
      if (s !== "paid") expect(depositNote(3000, s)).not.toMatch(/is paid/);
    }
  });
});
