// The billing half of the Razorpay adapter (PRD F16): request shapes and replies, read
// defensively; and the subscription Checkout signature. Fake fetch only.
import { createHmac } from "node:crypto";
import { razorpayBilling, subscriptionOf } from "@/lib/payments/razorpay";

type Call = { method: string; url: string; body: unknown };
function fake(reply: unknown, status = 200) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({
      method: init.method ?? "GET",
      url,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    });
    return Response.json(reply, { status });
  }) as typeof fetch;
  return { calls, fetchImpl };
}
const config = (fetchImpl: typeof fetch) => ({
  keyId: "rzp_test_FAKE0000000",
  keySecret: "fake_key_secret",
  webhookSecret: "fake_webhook_secret",
  fetchImpl,
});
const SUB = {
  id: "sub_TEST000001",
  entity: "subscription",
  plan_id: "plan_Studio000001",
  status: "active",
  current_end: 1_780_000_000,
  charge_at: 1_780_000_000,
  has_scheduled_changes: false,
  change_scheduled_at: null,
  payment_method: "card",
  notes: { app: "slatehour" },
};

describe("razorpayBilling", () => {
  it("creates a monthly subscription without Razorpay's own emails", async () => {
    const f = fake({ ...SUB, status: "created" });
    const r = await razorpayBilling(config(f.fetchImpl)).createSubscription({
      planId: "plan_Studio000001",
      totalCount: 120,
      notes: { app: "slatehour", tenant_id: "t" },
    });
    expect(r).toMatchObject({ ok: true, value: { id: "sub_TEST000001", status: "created" } });
    expect(f.calls[0]).toMatchObject({
      method: "POST",
      url: "https://api.razorpay.com/v1/subscriptions",
      body: {
        plan_id: "plan_Studio000001",
        total_count: 120,
        quantity: 1,
        customer_notify: false,
        notes: { app: "slatehour", tenant_id: "t" },
      },
    });
  });

  it("changes plan with PATCH, now or at the end of the cycle, and cancels at the cycle end", async () => {
    const f = fake(SUB);
    const b = razorpayBilling(config(f.fetchImpl));
    await b.changePlan("sub_TEST000001", "plan_Practice0001", "now");
    await b.changePlan("sub_TEST000001", "plan_Studio000001", "cycle_end");
    await b.cancel("sub_TEST000001", true);
    expect(f.calls.map((c) => [c.method, new URL(c.url).pathname, c.body])).toEqual([
      [
        "PATCH",
        "/v1/subscriptions/sub_TEST000001",
        { plan_id: "plan_Practice0001", schedule_change_at: "now", customer_notify: false },
      ],
      [
        "PATCH",
        "/v1/subscriptions/sub_TEST000001",
        { plan_id: "plan_Studio000001", schedule_change_at: "cycle_end", customer_notify: false },
      ],
      ["POST", "/v1/subscriptions/sub_TEST000001/cancel", { cancel_at_cycle_end: true }],
    ]);
  });

  it("passes on Razorpay's refusal as its code and description", async () => {
    const f = fake(
      {
        error: {
          code: "BAD_REQUEST_ERROR",
          description: "subscriptions cannot be updated when payment mode is UPI",
        },
      },
      400,
    );
    const r = await razorpayBilling(config(f.fetchImpl)).changePlan(
      "sub_TEST000001",
      "plan_Practice0001",
      "now",
    );
    expect(r).toEqual({
      ok: false,
      error: {
        status: 400,
        code: "BAD_REQUEST_ERROR",
        description: "subscriptions cannot be updated when payment mode is UPI",
      },
    });
  });

  it("lists invoices and drops ones it can't read", async () => {
    const f = fake({
      entity: "collection",
      items: [
        {
          id: "inv_1",
          amount: 250000,
          amount_paid: 250000,
          currency: "INR",
          status: "paid",
          issued_at: 1_777_000_000,
          paid_at: 1_777_000_100,
          billing_start: 1_777_000_000,
          billing_end: 1_779_600_000,
          short_url: "https://rzp.io/i/x",
        },
        { id: "inv_2" },
      ],
    });
    const r = await razorpayBilling(config(f.fetchImpl)).listInvoices("sub_TEST000001");
    expect(new URL(f.calls[0]!.url).searchParams.get("subscription_id")).toBe("sub_TEST000001");
    expect(r.ok && r.value).toEqual([
      expect.objectContaining({
        id: "inv_1",
        amount: 250000,
        currency: "INR",
        status: "paid",
        paidAt: new Date(1_777_000_100_000),
      }),
    ]);
  });

  it("reads a subscription defensively", () => {
    expect(subscriptionOf(SUB)).toMatchObject({
      id: "sub_TEST000001",
      currentEnd: new Date(1_780_000_000_000),
      paymentMethod: "card",
    });
    expect(subscriptionOf({ id: "order_1" })).toBeNull();
    expect(subscriptionOf(null)).toBeNull();
  });

  it("checks Checkout's subscription signature as payment_id|subscription_id with OUR ID", () => {
    const b = razorpayBilling(config(fake({}).fetchImpl));
    const good = createHmac("sha256", "fake_key_secret")
      .update("pay_TEST01|sub_TEST000001")
      .digest("hex");
    expect(b.checkoutSignatureMatches("sub_TEST000001", "pay_TEST01", good)).toBe(true);
    expect(b.checkoutSignatureMatches("sub_OTHER00001", "pay_TEST01", good)).toBe(false);
    const swapped = createHmac("sha256", "fake_key_secret")
      .update("sub_TEST000001|pay_TEST01")
      .digest("hex");
    expect(b.checkoutSignatureMatches("sub_TEST000001", "pay_TEST01", swapped)).toBe(false);
    expect(b.checkoutSignatureMatches("sub_TEST000001", "pay_TEST01", "nothex")).toBe(false);
  });
});
