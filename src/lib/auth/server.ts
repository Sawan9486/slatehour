// The app's auth: one Better Auth instance on the app's own pool (slatehour_app, role-checked),
// built on first use and rebuilt if that fails. Settings come from env only here.

import { headers } from "next/headers";
import { after } from "next/server";
import { env } from "@/env";
import { authPool, lookupMembershipsForUser, withTenant, type Tx } from "@/lib/db";
import type { MembershipRole } from "@/lib/db/values";
import { allowedEndpoints, createAuth, type Auth } from "./auth";
import { ipSourceFor } from "./client-ip";
import { resendSender } from "./magic-link-sender";
import {
  checkAccess,
  signedInMemberships,
  withAccessUsing,
  type Access,
  type AccessDeps,
} from "./require-role";
import { handleAuthRequest } from "./route";

/** Magic links only with a Resend key and an owner inbox to send to. */
export const magicLinkEnabled = () => Boolean(env.RESEND_API_KEY && env.OWNER_INBOX);
export const demoEnabled = () => env.DEMO_MODE;

let ready: Promise<Auth> | undefined;

export function getAuth(): Promise<Auth> {
  ready ??= authPool()
    .then((pool) =>
      createAuth({
        pool,
        appUrl: env.NEXT_PUBLIC_APP_URL,
        secret: env.BETTER_AUTH_SECRET,
        demoMode: demoEnabled(),
        magicLink: magicLinkEnabled()
          ? {
              ownerInbox: env.OWNER_INBOX!,
              send: resendSender({
                apiKey: env.RESEND_API_KEY!,
                from: env.EMAIL_FROM ?? "Slatehour <onboarding@resend.dev>",
                ownerInbox: env.OWNER_INBOX!,
              }),
              // After the response is sent, so the answer takes the same time for every address.
              schedule: (task) => after(task),
            }
          : null,
      }),
    )
    .catch((error: unknown) => {
      ready = undefined;
      throw error;
    });
  return ready;
}

export async function authRoute(request: Request): Promise<Response> {
  const auth = await getAuth();
  const appUrl = new URL(env.NEXT_PUBLIC_APP_URL);
  return handleAuthRequest(request, {
    handler: auth.handler,
    appOrigin: appUrl.origin,
    allowed: allowedEndpoints({ demo: demoEnabled(), magicLink: magicLinkEnabled() }),
    ipSource: ipSourceFor({ VERCEL: process.env.VERCEL }, appUrl),
  });
}

const accessDeps: AccessDeps = {
  sessionUser: async () => {
    const auth = await getAuth();
    const result = await auth.api.getSession({ headers: await headers() });
    if (!result) return null;
    return { id: result.user.id, email: result.user.email, name: result.user.name ?? null };
  },
  memberships: lookupMembershipsForUser,
};

/** requireRole(tenantId, "owner" | "staff"): throws AccessError (SIGNED_OUT, NOT_FOUND, FORBIDDEN). */
export function requireRole(tenantId: string, role: MembershipRole): Promise<Access> {
  return checkAccess(accessDeps, tenantId, role);
}

/** requireRole, then a withTenant transaction for that same tenant. */
export async function withAccess<T>(
  tenantId: string,
  role: MembershipRole,
  fn: (tx: Tx, access: Access) => Promise<T>,
): Promise<T> {
  return withAccessUsing<T>(accessDeps, withTenant, tenantId, role, fn);
}

export function currentMemberships() {
  return signedInMemberships(accessDeps);
}
