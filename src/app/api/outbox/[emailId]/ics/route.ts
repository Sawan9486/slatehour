import { z } from "zod";
import { AccessError } from "@/lib/auth/require-role";
import { currentMemberships, withAccess } from "@/lib/auth/server";
import { outboxScope } from "@/lib/outbox/access";
import { icsResponse, notFoundResponse } from "@/lib/outbox/ics-response";
import { outboxEmail } from "@/lib/outbox/queries";

type Context = { params: Promise<{ emailId: string }> };

// The stored appointment.ics, byte for byte (PRD F31.4), for the signed-in business's outbox.
// Another business's email, or (for staff) another person's booking, is a 404.
export async function GET(_request: Request, context: Context): Promise<Response> {
  const id = z.uuid().safeParse((await context.params).emailId);
  const me = await currentMemberships();
  const membership = me?.memberships[0];
  if (!id.success || !membership) return notFoundResponse();
  try {
    const email = await withAccess(membership.tenantId, "staff", (tx, access) =>
      outboxEmail(tx, id.data, outboxScope(access)),
    );
    return email?.ics ? icsResponse(email.ics) : notFoundResponse();
  } catch (error) {
    if (error instanceof AccessError) return notFoundResponse();
    throw error;
  }
}
