"use server";

// Find my booking (PRD F21): the same answer whoever asks. Logic in lib/public/find-booking.ts.

import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { env } from "@/env";
import { clientIp, ipSourceFor } from "@/lib/auth/client-ip";
import { withTenant } from "@/lib/db";
import { deliverCopies, deliveryConfig, recordDelivery } from "@/lib/email/send";
import { askForLinks, type FindAnswer } from "@/lib/public/find-booking";
import { getTenantBySlug } from "@/lib/tenancy/resolve-tenant";

export type FindState = { answer: FindAnswer | "error"; attempt: number } | null;

export async function findBookings(
  slug: string,
  previous: FindState,
  form: FormData,
): Promise<FindState> {
  const tenant = await getTenantBySlug(slug);
  if (!tenant) notFound();
  const attempt = (previous?.attempt ?? 0) + 1;
  const config = deliveryConfig(env);
  try {
    const r = await askForLinks(
      {
        withTenant,
        email: { appUrl: env.NEXT_PUBLIC_APP_URL, config },
        deliver: async (tenantId, written) => {
          if (config.mode === "outbox") return;
          await withTenant(tenantId, (tx) =>
            deliverCopies(written, config, null, recordDelivery(tx)),
          );
        },
      },
      {
        tenantId: tenant.id,
        email: form.get("email"),
        ip: clientIp(
          await headers(),
          ipSourceFor({ VERCEL: process.env.VERCEL }, new URL(env.NEXT_PUBLIC_APP_URL)),
        ),
        now: new Date(),
      },
    );
    if (r.after) {
      const work = r.after;
      after(() => work().catch(() => console.error("Find my booking: the email wasn't written.")));
    }
    return { answer: r.answer, attempt };
  } catch {
    console.error("Find my booking failed.");
    return { answer: "error", attempt };
  }
}
