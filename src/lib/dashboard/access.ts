// Which business a dashboard page is for, and who is asking (PRD F12). The business is one of the
// signed-in user's own memberships, picked by the slug in /dashboard/{slug}/…; the slug only
// chooses among memberships read fresh for this request, and requireRole checks it again. Never a
// cookie or a header. Someone else's slug is a 404, like a foreign ID.

import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { AccessError, type Access, type Membership } from "@/lib/auth/require-role";
import { currentMemberships, requireRole } from "@/lib/auth/server";
import type { MembershipRole } from "@/lib/db/values";

export type DashboardAccess = Access & { memberships: Membership[] };

const signInFor = (path: string) => `/signin?next=${encodeURIComponent(path)}`;

/** The signed-in user's memberships, once per request. */
export const dashboardMemberships = cache(() => currentMemberships());

/**
 * The membership for `slug`, checked with requireRole. Signed out: to sign-in, back to `path`
 * afterwards. Not a member, or a staff member on an owner page: 404.
 */
export const dashboardAccess = cache(
  async (slug: string, path: string, role: MembershipRole = "staff"): Promise<DashboardAccess> => {
    const me = await dashboardMemberships();
    if (!me) redirect(signInFor(path));
    const membership = me.memberships.find((m) => m.tenantSlug === slug);
    if (!membership) notFound();
    try {
      const access = await requireRole(membership.tenantId, role);
      return { ...access, memberships: me.memberships };
    } catch (error) {
      if (error instanceof AccessError && error.code === "SIGNED_OUT") redirect(signInFor(path));
      if (error instanceof AccessError) notFound();
      throw error;
    }
  },
);

/**
 * For server actions: the membership for `slug`, checked with requireRole. Throws AccessError
 * (SIGNED_OUT, NOT_FOUND, FORBIDDEN); accessFailure turns it into the action's answer.
 */
export async function actionAccess(slug: string, role: MembershipRole = "staff"): Promise<Access> {
  const me = await currentMemberships();
  if (!me) throw new AccessError("SIGNED_OUT");
  const membership = me.memberships.find((m) => m.tenantSlug === slug);
  if (!membership) throw new AccessError("NOT_FOUND");
  return requireRole(membership.tenantId, role);
}

/** Turns an AccessError from a server action into the action result the dashboard uses. */
export function accessFailure(
  error: unknown,
): { ok: false; code: "NOT_FOUND" | "FORBIDDEN" | "SIGNED_OUT"; message: string } | null {
  if (!(error instanceof AccessError)) return null;
  return {
    ok: false,
    code: error.code,
    message:
      error.code === "SIGNED_OUT"
        ? "Your session ended. Sign in again."
        : error.code === "FORBIDDEN"
          ? "Only the owner can do that."
          : "That isn't here any more.",
  };
}
