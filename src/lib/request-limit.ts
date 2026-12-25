// Counts one request against a per-visitor limit, from a server action.

import { headers } from "next/headers";
import { env } from "@/env";
import { clientIp, ipSourceFor } from "@/lib/auth/client-ip";
import { withTenant } from "@/lib/db";
import { hitLimit, ipKey, type Limit } from "@/lib/rate-limit";

export async function withinLimit(limit: Limit, tenantId: string): Promise<boolean> {
  const ip = clientIp(
    await headers(),
    ipSourceFor({ VERCEL: process.env.VERCEL }, new URL(env.NEXT_PUBLIC_APP_URL)),
  );
  return withTenant(tenantId, (tx) => hitLimit(tx, limit, ipKey(limit, ip), new Date()));
}
