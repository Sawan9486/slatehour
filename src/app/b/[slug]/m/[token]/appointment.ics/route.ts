import { env } from "@/env";
import { withTenant } from "@/lib/db";
import { currentIcs } from "@/lib/email/booking-emails";
import { loadManage } from "@/lib/public/manage";
import { getTenantBySlug } from "@/lib/tenancy/resolve-tenant";

type Context = { params: Promise<{ slug: string; token: string }> };

const PRIVATE = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex",
};

// "Add to calendar" on the confirmation and manage pages: the booking's event as it is now
// (METHOD:REQUEST with the current SEQUENCE, or METHOD:CANCEL once canceled).
export async function GET(_request: Request, context: Context): Promise<Response> {
  const { slug, token } = await context.params;
  const tenant = await getTenantBySlug(slug);
  const now = new Date();
  const manage = tenant ? await loadManage(tenant.id, token, now) : null;
  if (!tenant || !manage) {
    return new Response("This link doesn't work.", {
      status: 404,
      headers: { ...PRIVATE, "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  const ics = await withTenant(tenant.id, (tx) =>
    currentIcs(tx, tenant.id, manage.booking.id, token, env.NEXT_PUBLIC_APP_URL, now),
  );
  return new Response(ics, {
    headers: {
      ...PRIVATE,
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="appointment.ics"',
    },
  });
}
