// A stand-in for Razorpay's REST API on 127.0.0.1, for the browser tests: the app server gets
// RAZORPAY_API_URL pointing here (env.ts allows loopback only), so no test ever reaches Razorpay.
// Orders and refunds are answered in Razorpay's shapes; GET /__orders lists the orders made, so a
// test can find a booking's order. Checkout itself is never driven.

import { createServer, type Server } from "node:http";

export const FAKE_RAZORPAY_PORT = 3211;
/** The job routes' secret in the browser tests; the real one never reaches them. */
export const E2E_CRON_SECRET = "e2e-cron-secret-0123456789abcdef0123456789";

export const FAKE_KEYS = {
  RAZORPAY_KEY_ID: "rzp_test_E2EFAKE0000",
  RAZORPAY_KEY_SECRET: "e2e_fake_key_secret_not_real",
  RAZORPAY_WEBHOOK_SECRET: "e2e_fake_webhook_secret_not_real",
  RAZORPAY_PLAN_STUDIO: "plan_E2EStudio01",
  RAZORPAY_PLAN_PRACTICE: "plan_E2EPractice1",
  RAZORPAY_API_URL: `http://127.0.0.1:${FAKE_RAZORPAY_PORT}/v1`,
};

type Order = { id: string; amount: number; currency: string; notes: Record<string, string> };

type Subscription = {
  id: string;
  plan_id: string;
  status: string;
  notes: Record<string, string>;
};

export function startFakeRazorpay(): Promise<Server> {
  const orders: Order[] = [];
  const subscriptions: Subscription[] = [];
  const calls: { method: string; id: string; body: Record<string, unknown> }[] = [];
  let n = 0;
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c: Buffer) => (body += c.toString()));
    req.on("end", () => {
      const send = (status: number, json: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(json));
      };
      const url = req.url ?? "";
      if (req.method === "GET" && url === "/__orders") return send(200, orders);
      if (req.method === "POST" && url === "/v1/orders") {
        const input = JSON.parse(body) as Omit<Order, "id">;
        n += 1;
        const order = { ...input, id: `order_E2E${Date.now().toString(36)}${n}` };
        orders.push(order);
        return send(200, { ...order, entity: "order", status: "created" });
      }
      const refund = /^\/v1\/payments\/(pay_[A-Za-z0-9]+)\/refund$/.exec(url);
      if (req.method === "POST" && refund) {
        n += 1;
        return send(200, { id: `rfnd_E2E${n}`, payment_id: refund[1], status: "processed" });
      }
      if (req.method === "GET" && url === "/__subscriptions") return send(200, subscriptions);
      if (req.method === "POST" && url === "/v1/subscriptions") {
        const input = JSON.parse(body) as Omit<Subscription, "id" | "status">;
        n += 1;
        const id = `sub_E2E${Date.now().toString(36)}${n}`;
        const sub = { ...input, id, status: "created" };
        subscriptions.push(sub);
        return send(200, { ...sub, entity: "subscription" });
      }
      // Subscription updates, cancels and invoices for any sub_ ID. One starting sub_E2Eupi is
      // "paid by UPI": Razorpay's documented refusal. GET /__calls lists what was asked.
      if (req.method === "GET" && url === "/__calls") return send(200, calls);
      const one = /^\/v1\/subscriptions\/(sub_[A-Za-z0-9]+)(\/cancel)?$/.exec(url);
      if (one && (req.method === "PATCH" || (req.method === "POST" && one[2]))) {
        const input = JSON.parse(body) as Record<string, unknown>;
        const id = one[1]!;
        calls.push({ method: req.method, id, body: input });
        const later = input.schedule_change_at === "cycle_end";
        if (req.method === "PATCH" && id.startsWith("sub_E2Eupi")) {
          return send(400, {
            error: {
              code: "BAD_REQUEST_ERROR",
              description: "subscriptions cannot be updated when payment mode is UPI",
            },
          });
        }
        const end = Math.floor(Date.now() / 1000) + 20 * 86_400;
        return send(200, {
          id,
          entity: "subscription",
          plan_id: input.plan_id ?? "plan_E2EStudio01",
          status: one[2] && !input.cancel_at_cycle_end ? "cancelled" : "active",
          current_end: end,
          has_scheduled_changes: later,
          change_scheduled_at: later ? end : null,
        });
      }
      const invoices = /^\/v1\/invoices\?subscription_id=(sub_[A-Za-z0-9]+)/.exec(url);
      if (req.method === "GET" && invoices) {
        const issued = Math.floor(Date.now() / 1000) - 10 * 86_400;
        return send(200, {
          entity: "collection",
          count: 1,
          items: [
            {
              id: `inv_${invoices[1]!.slice(4)}`,
              amount: 250_000,
              amount_paid: 250_000,
              currency: "INR",
              status: "paid",
              issued_at: issued,
              paid_at: issued,
              billing_start: issued,
              billing_end: issued + 30 * 86_400,
              short_url: "https://rzp.io/i/e2eFake",
            },
          ],
        });
      }
      send(404, { error: { code: "NOT_FOUND", description: "Not in the fake." } });
    });
  });
  return new Promise((resolve) =>
    server.listen(FAKE_RAZORPAY_PORT, "127.0.0.1", () => resolve(server)),
  );
}
