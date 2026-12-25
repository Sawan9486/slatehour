// @vitest-environment node
// The Razorpay adapter (fetch mocked: no network), signatures, the shared-account marker, the
// test events, and the pay page's state. The database paths are in
// tests/integration/deposits.test.ts.
import { createHmac } from "node:crypto";
import { receiptFor, refundKeyFor, canPay } from "@/lib/payments/deposits";
import { depositNotes, readMarker } from "@/lib/payments/marker";
import { errorOf, razorpayProvider } from "@/lib/payments/razorpay";
import {
  checkoutSignatureMatches,
  hmacHex,
  webhookSignatureMatches,
} from "@/lib/payments/signatures";
import { buildEvent, signedEvent, testEventId } from "@/lib/payments/test-events";
import { payStateOf } from "@/lib/public/pay-view";

const T = "8b0c7d55-5c39-4e47-9a43-0b8a2b8d1e11";
const B = "0f8a3c1e-7a8e-4a55-b5d2-1f0e6a9c2b33";

type Call = { url: string; init: RequestInit };

function mockFetch(status: number, body: unknown, calls: Call[] = []): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
}

const config = { keyId: "rzp_test_FAKE0000", keySecret: "fake_secret", webhookSecret: "fake_wh" };

describe("razorpayProvider", () => {
  it("creates an order with Basic auth, the amount in cents, USD and the notes", async () => {
    const calls: Call[] = [];
    const p = razorpayProvider({
      ...config,
      fetchImpl: mockFetch(200, { id: "order_FAKE1", amount: 2000, currency: "USD" }, calls),
    });
    const r = await p.createOrder({
      amountCents: 2000,
      currency: "USD",
      receipt: "r1",
      notes: depositNotes(T, B),
    });
    expect(r).toEqual({
      ok: true,
      value: { orderId: "order_FAKE1", amountCents: 2000, currency: "USD" },
    });
    expect(calls[0]!.url).toBe("https://api.razorpay.com/v1/orders");
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.authorization).toBe(
      `Basic ${Buffer.from("rzp_test_FAKE0000:fake_secret").toString("base64")}`,
    );
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      amount: 2000,
      currency: "USD",
      receipt: "r1",
      notes: { app: "slatehour", tenant_id: T, booking_id: B },
    });
  });

  it("refunds with the idempotency header and reads the refund", async () => {
    const calls: Call[] = [];
    const p = razorpayProvider({
      ...config,
      apiUrl: "http://127.0.0.1:9/v1/",
      fetchImpl: mockFetch(200, { id: "rfnd_FAKE1", status: "processed" }, calls),
    });
    const r = await p.refund({
      paymentId: "pay_FAKE1",
      amountCents: 2000,
      idempotencyKey: "slatehour_refund_x",
      notes: {},
    });
    expect(r).toEqual({ ok: true, value: { refundId: "rfnd_FAKE1", status: "processed" } });
    expect(calls[0]!.url).toBe("http://127.0.0.1:9/v1/payments/pay_FAKE1/refund");
    expect((calls[0]!.init.headers as Record<string, string>)["x-refund-idempotency"]).toBe(
      "slatehour_refund_x",
    );
    for (const [status, want] of [
      ["pending", "pending"],
      ["failed", "failed"],
      ["created", "pending"],
    ]) {
      const q = razorpayProvider({
        ...config,
        fetchImpl: mockFetch(200, { id: "rfnd_2", status }),
      });
      expect(
        await q.refund({
          paymentId: "pay_1",
          amountCents: 1,
          idempotencyKey: "k".repeat(10),
          notes: {},
        }),
      ).toMatchObject({ ok: true, value: { status: want } });
    }
  });

  it("turns errors, network failures and odd replies into ProviderError without the keys", async () => {
    const p = razorpayProvider({
      ...config,
      fetchImpl: mockFetch(400, {
        error: {
          code: "BAD_REQUEST_ERROR",
          description: "Currency provided is not supported",
          field: "NA",
        },
      }),
    });
    const r = await p.createOrder({ amountCents: 1, currency: "USD", receipt: "r", notes: {} });
    expect(r).toEqual({
      ok: false,
      error: {
        status: 400,
        code: "BAD_REQUEST_ERROR",
        description: "Currency provided is not supported",
      },
    });

    const down = razorpayProvider({
      ...config,
      fetchImpl: (async () => {
        throw new Error("ECONNRESET fake_secret");
      }) as unknown as typeof fetch,
    });
    const d = await down.refund({
      paymentId: "pay_1",
      amountCents: 1,
      idempotencyKey: "k".repeat(10),
      notes: {},
    });
    expect(d).toMatchObject({ ok: false, error: { status: 0, code: "NETWORK_ERROR" } });
    expect(JSON.stringify(d)).not.toContain("fake_secret");

    const html = razorpayProvider({
      ...config,
      fetchImpl: mockFetch(502, "<html>bad gateway</html>"),
    });
    expect(
      await html.createOrder({ amountCents: 1, currency: "USD", receipt: "r", notes: {} }),
    ).toEqual({
      ok: false,
      error: { status: 502, code: "HTTP_502", description: "No description." },
    });

    const noId = razorpayProvider({ ...config, fetchImpl: mockFetch(200, { status: "x" }) });
    expect(
      await noId.createOrder({ amountCents: 1, currency: "USD", receipt: "r", notes: {} }),
    ).toMatchObject({ ok: false, error: { code: "MALFORMED_RESPONSE" } });
    expect(
      await noId.refund({
        paymentId: "pay_1",
        amountCents: 1,
        idempotencyKey: "k".repeat(10),
        notes: {},
      }),
    ).toMatchObject({ ok: false, error: { code: "MALFORMED_RESPONSE" } });
    expect(errorOf(500, null)).toEqual({
      status: 500,
      code: "HTTP_500",
      description: "No description.",
    });
  });

  it("checks both signatures through the adapter", () => {
    const p = razorpayProvider(config);
    const sig = createHmac("sha256", "fake_secret").update("order_1|pay_1").digest("hex");
    expect(p.checkoutSignatureMatches("order_1", "pay_1", sig)).toBe(true);
    expect(p.webhookSignatureMatches("{}", hmacHex("fake_wh", "{}"))).toBe(true);
    expect(p.keyId).toBe("rzp_test_FAKE0000");
  });
});

describe("signatures", () => {
  it("match only the exact order and payment, in constant time, and refuse junk", () => {
    const good = hmacHex("s", "order_1|pay_1");
    expect(checkoutSignatureMatches("s", "order_1", "pay_1", good)).toBe(true);
    expect(checkoutSignatureMatches("s", "order_1", "pay_1", good.toUpperCase())).toBe(true);
    expect(checkoutSignatureMatches("s", "order_2", "pay_1", good)).toBe(false);
    expect(checkoutSignatureMatches("other", "order_1", "pay_1", good)).toBe(false);
    expect(checkoutSignatureMatches("s", "", "pay_1", good)).toBe(false);
    expect(checkoutSignatureMatches("s", "order_1", "pay_1", "nothex")).toBe(false);
    expect(checkoutSignatureMatches("s", "order_1", "pay_1", good.slice(2))).toBe(false);
  });

  it("check the webhook over the raw body: one changed byte fails", () => {
    const body = '{"event":"order.paid"}';
    const sig = hmacHex("wh", body);
    expect(webhookSignatureMatches("wh", body, sig)).toBe(true);
    expect(webhookSignatureMatches("wh", body, ` ${sig}\n`)).toBe(true);
    expect(webhookSignatureMatches("wh", body.replace("paid", "Paid"), sig)).toBe(false);
  });
});

describe("the shared-account marker", () => {
  it("reads Slatehour's notes and nothing else", () => {
    expect(readMarker(depositNotes(T, B))).toEqual({ tenantId: T, bookingId: B });
    expect(readMarker({ app: "another-app", tenant_id: T, booking_id: B })).toBeNull();
    expect(readMarker([])).toBeNull();
    expect(readMarker(undefined)).toBeNull();
    expect(readMarker({ app: "slatehour", tenant_id: "x", booking_id: B })).toBeNull();
  });
});

describe("keys, receipts and states", () => {
  it("makes receipts of at most 40 characters and a refund key from the booking ID only", () => {
    expect(receiptFor(B, new Date("2026-12-23T00:00:00Z")).length).toBeLessThanOrEqual(40);
    expect(refundKeyFor(B)).toBe(`slatehour_refund_${B.replaceAll("-", "")}`);
    expect(refundKeyFor(B)).toMatch(/^[A-Za-z0-9_-]{10,}$/);
  });

  it("can pay only a pending booking held past now with a deposit owed", () => {
    const now = new Date("2026-12-23T12:00:00Z");
    const ok = {
      id: B,
      tenantId: T,
      status: "pending_payment" as const,
      depositCents: 2000,
      depositStatus: "pending" as const,
      holdExpiresAt: new Date(now.getTime() + 60_000),
      paymentOrderId: null,
    };
    expect(canPay(ok, now)).toBe(true);
    expect(canPay({ ...ok, holdExpiresAt: now }, now)).toBe(false);
    expect(canPay({ ...ok, holdExpiresAt: null }, now)).toBe(false);
    expect(canPay({ ...ok, status: "expired" }, now)).toBe(false);
    expect(canPay({ ...ok, depositStatus: "paid" }, now)).toBe(false);
  });

  it("gives the pay page one state per situation", () => {
    const now = new Date("2026-12-23T12:00:00Z");
    const later = new Date(now.getTime() + 60_000);
    const s = (
      status: string,
      depositStatus: string,
      paymentId: string | null = null,
      hold: Date | null = later,
    ) => payStateOf({ status, depositStatus, paymentId, holdExpiresAt: hold }, now);
    expect(s("pending_payment", "pending")).toBe("pay");
    expect(s("pending_payment", "pending", null, now)).toBe("hold_over");
    expect(s("expired", "pending")).toBe("hold_over");
    expect(s("confirmed", "paid", "pay_1")).toBe("confirmed");
    expect(s("completed", "paid", "pay_1")).toBe("confirmed");
    expect(s("expired", "refund_due", "pay_1")).toBe("refunded_taken");
    expect(s("expired", "refunded", "pay_1")).toBe("refunded_taken");
    expect(s("canceled", "refunded", "pay_1")).toBe("refunded_canceled");
    expect(s("canceled", "pending")).toBe("hold_over");
  });
});

describe("test events", () => {
  it("are shaped like Razorpay's and signed over the exact body", () => {
    const input = {
      tenantId: T,
      bookingId: B,
      orderId: "order_1",
      paymentId: "pay_1",
      amountCents: 2000,
    };
    const paid = buildEvent("order.paid", input);
    expect(paid).toMatchObject({
      entity: "event",
      event: "order.paid",
      contains: ["payment", "order"],
    });
    expect(buildEvent("refund.failed", input)).toMatchObject({ contains: ["refund", "payment"] });
    expect(buildEvent("payment.failed", input)).toMatchObject({
      payload: { payment: { entity: { status: "failed", error_reason: "payment_failed" } } },
    });
    const signed = signedEvent("wh", paid, "evt_fixed123");
    expect(signed.headers["x-razorpay-event-id"]).toBe("evt_fixed123");
    expect(
      webhookSignatureMatches("wh", signed.body, signed.headers["x-razorpay-signature"]!),
    ).toBe(true);
    expect(testEventId()).toMatch(/^evt_test[0-9a-f]{16}$/);
  });
});
