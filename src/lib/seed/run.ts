// Writes generated rows. Each tenant in one withTenant transaction as the owner role: row
// security is forced for the owner too, so the seed sets the tenant like the app does. Only demo
// tenants (is_demo) are deleted and recreated; anything else is left alone.

import { and, eq, sql } from "drizzle-orm";
import type { Database, Tx } from "@/lib/db";
import { localToUtc } from "@/lib/dates";
import {
  breaks,
  clients,
  memberships,
  services,
  staff,
  staffServices,
  tenants,
  timeOff,
  workingHours,
} from "@/lib/db/schema";
import { insertBookings } from "@/lib/booking/create";
import { unusableTokenHash } from "@/lib/booking/tokens";
import { DEMO_ACCOUNTS } from "@/lib/auth/demo-accounts";
import { JUNIPER, STONECROP } from "./data";
import { generateTenantSeed, SEED_NOW_LOCAL, type SeedRows } from "./generate";
import { writeSeedOutbox } from "./outbox";
import {
  OWNER_INBOX_MEMBERSHIP_ID,
  OWNER_INBOX_TENANT_SLUG,
  OWNER_INBOX_USER_ID,
  OwnerInboxError,
  parseOwnerInbox,
} from "./owner-inbox";

async function insertChunked<T>(insert: (rows: T[]) => Promise<unknown>, rows: T[], size = 500) {
  for (let i = 0; i < rows.length; i += size) await insert(rows.slice(i, i + size));
}

/**
 * Everything of a seeded business but its own row and its memberships. People still there (the
 * nightly reset keeps the demo accounts' staff records) are put back as they were.
 */
export async function insertSeedRows(tx: Tx, rows: SeedRows): Promise<void> {
  await tx
    .insert(staff)
    .values(rows.staff)
    .onConflictDoUpdate({
      target: staff.id,
      set: {
        displayName: sql`excluded.display_name`,
        credentials: sql`excluded.credentials`,
        bio: sql`excluded.bio`,
        initials: sql`excluded.initials`,
        active: sql`excluded.active`,
        sortOrder: sql`excluded.sort_order`,
        createdAt: sql`excluded.created_at`,
      },
    });
  await tx.insert(services).values(rows.services);
  await tx.insert(staffServices).values(rows.staffServices);
  await tx.insert(workingHours).values(rows.workingHours);
  if (rows.breaks.length) await tx.insert(breaks).values(rows.breaks);
  if (rows.timeOff.length) await tx.insert(timeOff).values(rows.timeOff);
  await insertChunked((chunk) => tx.insert(clients).values(chunk), rows.clients);
  await insertBookings(tx, rows.bookings, rows.events);
}

export async function writeTenantSeed(
  db: Database,
  rows: SeedRows,
  /** More writes in the same transaction, after the rows (the demo outbox). */
  after?: (tx: Tx) => Promise<unknown>,
): Promise<void> {
  const tenantId = rows.tenant.id!;
  await db.withTenant(tenantId, async (tx) => {
    const [existing] = await tx
      .select({ isDemo: tenants.isDemo })
      .from(tenants)
      .where(eq(tenants.id, tenantId));
    if (existing && !existing.isDemo) {
      throw new Error(
        `Tenant ${rows.tenant.slug} exists and isn't a demo tenant; not touching it.`,
      );
    }
    // Cascades to every row of this tenant.
    await tx.delete(tenants).where(and(eq(tenants.id, tenantId), eq(tenants.isDemo, true)));
    await tx.insert(tenants).values(rows.tenant);
    await insertSeedRows(tx, rows);
    if (rows.memberships.length) await tx.insert(memberships).values(rows.memberships);
    if (after) await after(tx);
  });
}

export const DEMO_TENANTS = [JUNIPER, STONECROP];

/**
 * The three demo users (global rows, no tenant). Upserted by fixed ID, so sessions and
 * memberships keep pointing at the same users across reseeds.
 */
export async function upsertDemoUsers(db: Database): Promise<void> {
  for (const a of Object.values(DEMO_ACCOUNTS)) {
    await db.pool.query(
      `insert into users (id, email, name, email_verified) values ($1, $2, $3, true)
       on conflict (id) do update
         set email = excluded.email, name = excluded.name, email_verified = true, updated_at = now()`,
      [a.userId, a.email, a.name],
    );
  }
}

/**
 * The owner-inbox user (see owner-inbox.ts): upserted by its fixed ID with a verified address
 * when OWNER_INBOX is set, deleted (with its sessions and memberships) when it isn't. Refuses to
 * take over an address another user already has.
 */
export async function syncOwnerInboxUser(db: Database, ownerInbox: string | null): Promise<void> {
  if (ownerInbox === null) {
    await db.pool.query("delete from users where id = $1", [OWNER_INBOX_USER_ID]);
    return;
  }
  const { rows } = await db.pool.query<{ id: string }>(
    "select id from users where email = $1 and id <> $2",
    [ownerInbox, OWNER_INBOX_USER_ID],
  );
  if (rows.length > 0) {
    throw new OwnerInboxError(
      "Another user already has the OWNER_INBOX address; the seed won't take it over.",
    );
  }
  // One statement, so one step: when the stored address changes, sessions opened with the old
  // address go with it (the user ID is fixed, so they would otherwise sign in as the new one).
  await db.pool.query(
    `with signed_out as (
       delete from sessions
       where user_id = $1 and exists (select 1 from users where id = $1 and email <> $2)
     )
     insert into users (id, email, name, email_verified) values ($1, $2, null, true)
     on conflict (id) do update set email = excluded.email, email_verified = true, updated_at = now()`,
    [OWNER_INBOX_USER_ID, ownerInbox],
  );
}

export type SeedOptions = {
  /** OWNER_INBOX as read from the environment; validated here. Unset means no owner-inbox user. */
  ownerInbox?: string | null;
  /** NEXT_PUBLIC_APP_URL, for the links in the seeded outbox emails. */
  appUrl?: string;
};

/** Both demo tenants for a seed date, with the demo users and their memberships, and the
 *  owner-inbox user when OWNER_INBOX is set. Manage-token hashes are random and thrown away. */
export async function seedDemoTenants(
  db: Database,
  today: string,
  options: SeedOptions = {},
): Promise<SeedRows[]> {
  const ownerInbox = parseOwnerInbox(options.ownerInbox);
  await upsertDemoUsers(db);
  await syncOwnerInboxUser(db, ownerInbox);
  const out: SeedRows[] = [];
  for (const def of DEMO_TENANTS) {
    const rows = generateTenantSeed(def, today, { tokenHash: unusableTokenHash });
    if (ownerInbox !== null && def.slug === OWNER_INBOX_TENANT_SLUG) {
      rows.memberships.push({
        id: OWNER_INBOX_MEMBERSHIP_ID,
        tenantId: rows.tenant.id!,
        userId: OWNER_INBOX_USER_ID,
        role: "owner",
        staffId: null,
        createdAt: rows.memberships[0]?.createdAt,
      });
    }
    const now = localToUtc(today, SEED_NOW_LOCAL, rows.tenant.timezone!)!;
    await writeTenantSeed(db, rows, (tx) =>
      writeSeedOutbox(tx, rows, now, options.appUrl ?? "http://localhost:3000"),
    );
    out.push(rows);
  }
  return out;
}
