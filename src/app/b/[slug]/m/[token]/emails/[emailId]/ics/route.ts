import { z } from "zod";
import { withTenant } from "@/lib/db";
import { CLIENT_KINDS, outboxEmail } from "@/lib/outbox/queries";
import { loadManage } from "@/lib/public/manage";
import { getTenantBySlug } from "@/lib/tenancy/resolve-tenant";
import { icsResponse, notFoundResponse } from "@/lib/outbox/ics-response";

type Context = { params: Promise<{ slug: string; token: string; emailId: string }> };

// The stored appointment.ics of one of this booking's emails, byte for byte (PRD F31.4), under
// the same rule as the client view: the manage token opens this booking's emails only.
export async function GET(_request: Request, context: Context): Promise<Response> {
  const { slug, token, emailId } = await context.params;
  const id = z.uuid().safeParse(emailId);
  const tenant = await getTenantBySlug(slug);
  const manage = tenant && id.success ? await loadManage(tenant.id, token, new Date()) : null;
  if (!tenant || !manage || !id.success) return notFoundResponse();
  const email = await withTenant(tenant.id, (tx) =>
    outboxEmail(tx, id.data, { bookingId: manage.booking.id, kinds: CLIENT_KINDS }),
  );
  return email?.ics ? icsResponse(email.ics) : notFoundResponse();
}
