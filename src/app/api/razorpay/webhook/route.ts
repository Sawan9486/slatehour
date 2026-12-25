// Razorpay webhooks (ARCHITECTURE section 6). Logic in src/lib/payments/webhook.ts.
import { after } from "next/server";
import { appWebhookDeps } from "@/lib/payments/app-deps";
import { handleWebhook } from "@/lib/payments/webhook";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const deps = appWebhookDeps();
  // Deposits switched off: nothing here can be checked, so nothing is accepted.
  if (!deps) return Response.json({ ok: false, error: "NOT_CONFIGURED" }, { status: 503 });
  const raw = await request.text();
  const result = await handleWebhook(deps, raw, {
    signature: request.headers.get("x-razorpay-signature"),
    eventId: request.headers.get("x-razorpay-event-id"),
  });
  if (result.after) {
    const work = result.after;
    after(() =>
      work().catch(() =>
        console.error("Razorpay webhook: after-commit work failed; the job retries refunds."),
      ),
    );
  }
  return Response.json(result.body, {
    status: result.status,
    headers: { "cache-control": "no-store" },
  });
}
