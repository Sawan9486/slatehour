// Who may do what, decided on every request from three things only: a session Better Auth found
// (signature checked, not expired, not signed out), its user ID, and that user's memberships read
// fresh through lookup.memberships_for_user. Never from the session body, a cookie, a header, a
// form field or the URL. Any error fails closed.

import type { Tx } from "@/lib/db";
import type { MembershipRole } from "@/lib/db/values";

export type SessionUser = { id: string; email: string; name: string | null };

export type Membership = {
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  role: MembershipRole;
  staffId: string | null;
};

export type Access = { user: SessionUser } & Membership;

export type AccessDeps = {
  /** The signed-in user, or null. Throws on errors (that fails closed). */
  sessionUser: () => Promise<SessionUser | null>;
  memberships: (userId: string) => Promise<Membership[]>;
};

/** SIGNED_OUT: no valid session. NOT_FOUND: not a member (404, never 403). FORBIDDEN: a staff
 *  member asking for an owner action (PRD F12.3). */
export type AccessCode = "SIGNED_OUT" | "NOT_FOUND" | "FORBIDDEN";

export class AccessError extends Error {
  readonly code: AccessCode;
  constructor(code: AccessCode) {
    super(
      code === "SIGNED_OUT"
        ? "Sign in to continue."
        : code === "NOT_FOUND"
          ? "Not found."
          : "Only the owner can do that.",
    );
    this.name = "AccessError";
    this.code = code;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Owners may do everything; "staff" means any member of that business. */
export async function checkAccess(
  deps: AccessDeps,
  tenantId: string,
  need: MembershipRole,
): Promise<Access> {
  const user = await deps.sessionUser();
  if (!user || typeof user.id !== "string" || !UUID.test(user.id)) {
    throw new AccessError("SIGNED_OUT");
  }
  if (typeof tenantId !== "string" || !UUID.test(tenantId)) throw new AccessError("NOT_FOUND");
  const membership = (await deps.memberships(user.id)).find((m) => m.tenantId === tenantId);
  if (!membership) throw new AccessError("NOT_FOUND");
  if (need === "owner" && membership.role !== "owner") throw new AccessError("FORBIDDEN");
  return { user, ...membership };
}

/** The signed-in user and every business they belong to (for the dashboard's own choice). */
export async function signedInMemberships(
  deps: AccessDeps,
): Promise<{ user: SessionUser; memberships: Membership[] } | null> {
  const user = await deps.sessionUser();
  if (!user) return null;
  return { user, memberships: await deps.memberships(user.id) };
}

/** checkAccess, then run fn in a tenant transaction for that same tenant (and only then). */
export async function withAccessUsing<T>(
  deps: AccessDeps,
  runInTenant: <R>(tenantId: string, fn: (tx: Tx) => Promise<R>) => Promise<R>,
  tenantId: string,
  need: MembershipRole,
  fn: (tx: Tx, access: Access) => Promise<T>,
): Promise<T> {
  const access = await checkAccess(deps, tenantId, need);
  return runInTenant(access.tenantId, (tx) => fn(tx, access));
}
