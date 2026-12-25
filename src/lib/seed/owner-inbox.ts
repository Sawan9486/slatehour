// The owner-inbox account. Sign-up is off, so a magic link can
// sign someone in only when a verified user with that address exists. When OWNER_INBOX is set,
// the seed makes that user an owner of Juniper Row; when it isn't, the user is removed. Fixed IDs,
// so a reseed (and the nightly reset) gives the same rows.

import { z } from "zod";
import { DEMO_ACCOUNTS } from "@/lib/auth/demo-accounts";

export const OWNER_INBOX_USER_ID = "5e1a7c00-0000-4000-8000-0000000014b0";
export const OWNER_INBOX_MEMBERSHIP_ID = "5e1a7c00-0000-4000-8000-0000000014b1";
export const OWNER_INBOX_TENANT_SLUG = "juniper-row";

const demoEmails = new Set(Object.values(DEMO_ACCOUNTS).map((a) => a.email.toLowerCase()));

const ownerInboxSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(
    z
      .email({ error: "OWNER_INBOX must be an email address." })
      .max(254, { error: "OWNER_INBOX is too long." })
      .refine((e) => !demoEmails.has(e), {
        error: "OWNER_INBOX can't be one of the demo accounts' addresses.",
      }),
  );

export class OwnerInboxError extends Error {}

/** OWNER_INBOX from the environment: null when unset or blank; throws when it isn't valid. */
export function parseOwnerInbox(raw: string | undefined | null): string | null {
  if (raw === undefined || raw === null || raw.trim() === "") return null;
  const parsed = ownerInboxSchema.safeParse(raw);
  if (!parsed.success) throw new OwnerInboxError(parsed.error.issues[0]!.message);
  return parsed.data;
}
