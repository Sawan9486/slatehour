// Other apps may use the same Razorpay account. Everything Slatehour creates
// (orders, Checkout payments, refunds) carries these notes; the webhook ignores, with a 200, any
// event whose notes don't, and acts only on the tenant and booking named here (checked against
// our own row, which must hold the same order).

import { z } from "zod";

export const SLATEHOUR_APP = "slatehour";

export function depositNotes(tenantId: string, bookingId: string): Record<string, string> {
  return { app: SLATEHOUR_APP, tenant_id: tenantId, booking_id: bookingId };
}

const markerSchema = z.object({
  app: z.literal(SLATEHOUR_APP),
  tenant_id: z.uuid(),
  booking_id: z.uuid(),
});

export type Marker = { tenantId: string; bookingId: string };

/** The tenant and booking from Slatehour's notes, or null for anyone else's (or empty `[]`). */
export function readMarker(notes: unknown): Marker | null {
  const parsed = markerSchema.safeParse(notes);
  return parsed.success
    ? { tenantId: parsed.data.tenant_id, bookingId: parsed.data.booking_id }
    : null;
}

/** Notes for a subscription (PRD F16.2): the app, the tenant, and which plan it is for. */
export function subscriptionNotes(
  tenantId: string,
  plan: string,
  replaces: string | null,
): Record<string, string> {
  return {
    app: SLATEHOUR_APP,
    tenant_id: tenantId,
    plan,
    ...(replaces ? { replaces } : {}),
  };
}

const subscriptionMarkerSchema = z.object({
  app: z.literal(SLATEHOUR_APP),
  tenant_id: z.uuid(),
});

/** The tenant from a subscription's notes, or null for anyone else's subscription. */
export function readSubscriptionMarker(notes: unknown): { tenantId: string } | null {
  const parsed = subscriptionMarkerSchema.safeParse(notes);
  return parsed.success ? { tenantId: parsed.data.tenant_id } : null;
}
