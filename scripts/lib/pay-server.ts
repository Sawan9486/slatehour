// The browser half of the Razorpay check, local only: a page that creates a USD test order, opens
// Razorpay Checkout for it (an international test card), verifies the payment signature, captures
// the payment if it is only authorised, and refunds it on request. It lives in scripts/ and runs as
// its own tiny server on 127.0.0.1, so it is never part of the Next.js build.
//
// Other apps may use the same Razorpay account: this server refunds only payments it saw paid, for
// orders it created in this run, and checks Razorpay's copy of the order carries app=slatehour.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import {
  call,
  createUsdOrder,
  describe,
  isSlatehourOrder,
  signatureMatches,
  SLATEHOUR_NOTES,
  type Credentials,
  type Fetch,
  type Order,
  type Payment,
  type Refund,
} from "./razorpay-api.ts";

export const DEPOSIT_CENTS = 500; // $5.00

type Json = Record<string, unknown>;

function send(res: ServerResponse, status: number, body: Json | string) {
  const html = typeof body === "string";
  res.writeHead(status, {
    "content-type": html ? "text/html; charset=utf-8" : "application/json",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });
  res.end(html ? body : JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Json | null> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 10_000) return null;
    chunks.push(chunk as Buffer);
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return value && typeof value === "object" ? (value as Json) : null;
  } catch {
    return null;
  }
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

function summary(p: Payment) {
  return {
    payment: p.id,
    status: p.status,
    currency: p.currency,
    amount: p.amount,
    method: p.method,
    international: p.international,
    captured: p.captured,
    amountRefunded: p.amount_refunded,
    refundStatus: p.refund_status,
    contact: p.contact ?? null,
  };
}

export function createPayServer(
  creds: Credentials,
  options: { fetchImpl?: Fetch; log?: (line: string) => void } = {},
): Server {
  const { fetchImpl } = options;
  const log = options.log ?? ((line: string) => console.log(line));
  const orders = new Map<string, number>(); // order ID -> amount, created by this run
  const paid = new Map<string, string>(); // payment ID -> order ID, verified by this run

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/") return send(res, 200, page(creds.keyId));
    if (req.method !== "POST") return send(res, 404, { error: "Not found." });
    // Only this page may post here: a site open in another tab can't drive it.
    const here = req.socket.localPort;
    const origin = str(req.headers.origin);
    if (origin !== `http://localhost:${here}` && origin !== `http://127.0.0.1:${here}`) {
      return send(res, 403, { error: "Wrong origin." });
    }
    const body = await readJson(req);
    if (!body) return send(res, 400, { error: "Send JSON." });

    if (url.pathname === "/api/order") {
      const order = await createUsdOrder(
        creds,
        DEPOSIT_CENTS,
        "4.0 check: Checkout payment",
        fetchImpl,
      );
      if (!order.ok) {
        log(`FAIL  order: ${describe(order.error)}`);
        return send(res, 502, { error: describe(order.error) });
      }
      orders.set(order.data.id, order.data.amount);
      log(`order    ${order.data.id}  ${order.data.currency} ${order.data.amount}`);
      return send(res, 200, {
        keyId: creds.keyId,
        orderId: order.data.id,
        amount: order.data.amount,
        currency: order.data.currency,
        notes: { ...SLATEHOUR_NOTES, purpose: "4.0 check: Checkout payment" },
      });
    }

    if (url.pathname === "/api/verify") {
      const orderId = str(body.razorpay_order_id);
      const paymentId = str(body.razorpay_payment_id);
      const amount = orders.get(orderId);
      if (amount === undefined) return send(res, 400, { error: "Not an order from this run." });
      if (!signatureMatches(creds.keySecret, orderId, paymentId, str(body.razorpay_signature))) {
        log(`FAIL  signature for ${paymentId || "(no payment ID)"} did not match`);
        return send(res, 400, { error: "The payment signature did not match." });
      }
      let payment = await call<Payment>(
        creds,
        "GET",
        `/payments/${encodeURIComponent(paymentId)}`,
        undefined,
        fetchImpl,
      );
      if (!payment.ok) return send(res, 502, { error: describe(payment.error) });
      if (payment.data.order_id !== orderId)
        return send(res, 400, { error: "Payment is for another order." });
      if (payment.data.status === "authorized") {
        log(`payment  ${paymentId} authorised only; capturing`);
        payment = await call<Payment>(
          creds,
          "POST",
          `/payments/${encodeURIComponent(paymentId)}/capture`,
          { amount, currency: payment.data.currency },
          fetchImpl,
        );
        if (!payment.ok) return send(res, 502, { error: describe(payment.error) });
      }
      paid.set(paymentId, orderId);
      const s = summary(payment.data);
      log(
        `payment  ${s.payment}  ${s.status}  ${s.currency} ${s.amount}  method=${s.method}  international=${s.international}  contact=${s.contact ?? "-"}`,
      );
      return send(res, 200, { signature: "ok", ...s });
    }

    if (url.pathname === "/api/refund" || url.pathname === "/api/payment") {
      const paymentId = str(body.payment);
      const orderId = paid.get(paymentId);
      if (!orderId) return send(res, 400, { error: "Not a payment from this run." });
      if (url.pathname === "/api/refund") {
        const order = await call<Order>(
          creds,
          "GET",
          `/orders/${encodeURIComponent(orderId)}`,
          undefined,
          fetchImpl,
        );
        if (!order.ok) return send(res, 502, { error: describe(order.error) });
        if (!isSlatehourOrder(order.data)) {
          return send(res, 400, {
            error: "That order isn't marked as Slatehour's; not refunding.",
          });
        }
        const refund = await call<Refund>(
          creds,
          "POST",
          `/payments/${encodeURIComponent(paymentId)}/refund`,
          { notes: { ...SLATEHOUR_NOTES, purpose: "4.0 check: refund" } },
          fetchImpl,
        );
        if (!refund.ok) {
          log(`FAIL  refund: ${describe(refund.error)}`);
          return send(res, 502, { error: describe(refund.error) });
        }
        log(
          `refund   ${refund.data.id}  ${refund.data.status}  amount ${refund.data.amount}  speed ${refund.data.speed_processed ?? "-"}`,
        );
      }
      const payment = await call<Payment>(
        creds,
        "GET",
        `/payments/${encodeURIComponent(paymentId)}`,
        undefined,
        fetchImpl,
      );
      if (!payment.ok) return send(res, 502, { error: describe(payment.error) });
      const s = summary(payment.data);
      log(
        `payment  ${s.payment}  ${s.status}  refunded ${s.amountRefunded}  refund_status=${s.refundStatus ?? "-"}`,
      );
      return send(res, 200, s);
    }
    return send(res, 404, { error: "Not found." });
  }

  return createServer((req, res) => {
    handle(req, res).catch(() =>
      send(res, 500, { error: "Something went wrong; see the terminal." }),
    );
  });
}

/** The page. The key ID is public (Checkout gets it); nothing else from the server is inlined. */
export function page(keyId: string): string {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Slatehour 4.0: pay and refund (test mode)</title>
<style>
body{font:16px/1.5 system-ui,sans-serif;max-width:40rem;margin:3rem auto;padding:0 1rem;color:#1f2a24;background:#f6f2e9}
h1{font-size:1.75rem;line-height:1.2;text-wrap:balance}
button{font:inherit;min-height:3rem;padding:0 1.25rem;margin:.5rem .5rem 0 0;cursor:pointer}
pre{background:#fff;border:1px solid #d8d2c4;padding:1rem;white-space:pre-wrap;min-height:6rem}
.nb{white-space:nowrap}
</style></head><body>
<h1>Slatehour 4.0: pay and <span class="nb">refund a test order</span></h1>
<p>Test mode only. Creates a $5.00 USD order noted <code>app=slatehour</code>, opens Razorpay Checkout,
then refunds the payment. Nothing here is real money.</p>
<ol>
<li>Card: international Visa <b>4012 8888 8888 1881</b>, any future expiry, any CVV.</li>
<li>On the test bank page, enter any OTP of 4 to 10 digits to succeed.</li>
<li>The phone number is prefilled as a US number, to see whether Checkout accepts it.</li>
</ol>
<button id="pay">Pay $5.00 in Checkout</button>
<button id="refund" disabled>Refund it</button>
<button id="again" disabled>Check refund status</button>
<pre id="out" aria-live="polite">Ready.</pre>
<script src="https://checkout.razorpay.com/v1/checkout.js"></script>
<script>
const out = document.getElementById("out");
const show = (label, data) => { out.textContent = label + "\\n" + JSON.stringify(data, null, 2); };
const post = async (path, body) => {
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || ("HTTP " + r.status));
  return data;
};
let paymentId = "";
document.getElementById("pay").onclick = async () => {
  try {
    const o = await post("/api/order");
    show("Order created. Checkout is opening.", o);
    const rzp = new Razorpay({
      key: ${JSON.stringify(keyId)}, amount: o.amount, currency: o.currency, order_id: o.orderId,
      name: "Slatehour (test)", description: "Deposit check, test mode",
      prefill: { name: "Test Client", email: "test.client@example.com", contact: "+15125550123" },
      notes: o.notes,
      handler: async (resp) => {
        try {
          const v = await post("/api/verify", resp);
          paymentId = v.payment;
          document.getElementById("refund").disabled = false;
          show("Paid and verified.", v);
        } catch (e) { show("Verification failed.", { error: e.message }); }
      },
      modal: { ondismiss: () => show("Checkout closed without paying.", {}) },
    });
    rzp.on("payment.failed", (r) => show("Payment failed.", r.error));
    rzp.open();
  } catch (e) { show("Could not start.", { error: e.message }); }
};
document.getElementById("refund").onclick = async () => {
  try { show("Refund requested.", await post("/api/refund", { payment: paymentId })); document.getElementById("again").disabled = false; }
  catch (e) { show("Refund failed.", { error: e.message }); }
};
document.getElementById("again").onclick = async () => {
  try { show("Payment now.", await post("/api/payment", { payment: paymentId })); }
  catch (e) { show("Could not check.", { error: e.message }); }
};
</script></body></html>`;
}
