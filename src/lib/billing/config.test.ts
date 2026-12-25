import {
  billingConfig,
  formatMinor,
  LIST_PRICE_USD_CENTS,
  planForPlanId,
  plansReady,
} from "./config";

const env = {
  BILLING_CURRENCY: "INR",
  BILLING_AMOUNT_STUDIO: 250_000,
  BILLING_AMOUNT_PRACTICE: 680_000,
  RAZORPAY_PLAN_STUDIO: "plan_Studio000001",
  RAZORPAY_PLAN_PRACTICE: undefined,
};

describe("billing config", () => {
  it("reads the currency, amounts and plan IDs from the environment", () => {
    const c = billingConfig(env);
    expect(c).toEqual({
      currency: "INR",
      amounts: { studio: 250_000, practice: 680_000 },
      planIds: { studio: "plan_Studio000001", practice: null },
    });
    expect(plansReady(c)).toBe(false);
    expect(plansReady(billingConfig({ ...env, RAZORPAY_PLAN_PRACTICE: "plan_Practice0001" }))).toBe(
      true,
    );
    expect(planForPlanId(c, "plan_Studio000001")).toBe("studio");
    expect(planForPlanId(c, "plan_AnotherApp01")).toBeNull();
    expect(planForPlanId(c, null)).toBeNull();
  });
  it("keeps the USD list prices apart from what the test plan bills", () => {
    expect(LIST_PRICE_USD_CENTS).toEqual({ starter: 0, studio: 2900, practice: 7900 });
    expect(formatMinor(250_000, "INR")).toBe("₹2,500");
    expect(formatMinor(249_950, "INR")).toBe("₹2,499.50");
    expect(formatMinor(1_250_000, "INR")).toBe("₹12,500");
    expect(formatMinor(2900, "USD")).toBe("$29");
    expect(formatMinor(1000, "JPY")).toBe("¥1,000");
  });
});
