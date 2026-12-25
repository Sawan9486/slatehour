// Who sees which outbox emails in the dashboard: owners every email of their business, staff
// only those of their own bookings (PRD F31.1). The business comes from the session only.

import type { Access } from "@/lib/auth/require-role";

/** A staff ID no booking can have: a staff login without a staff row sees no emails. */
const NO_STAFF = "00000000-0000-0000-0000-000000000000";

export function outboxScope(access: Pick<Access, "role" | "staffId">): { staffId: string | null } {
  return { staffId: access.role === "owner" ? null : (access.staffId ?? NO_STAFF) };
}
