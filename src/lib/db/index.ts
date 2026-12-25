// The app's way into the database: withTenant for tenant data, lookup helpers for the few reads
// that happen before the tenant is known. Connects as DATABASE_URL (slatehour_app) on first use,
// never at import or build time, and refuses to serve if that role could get around row security.

import { env } from "@/env";
import { createDatabase, type Database, type Tx } from "./client";
import { finishJobRun, startJobRun, tidyGlobalTables, type JobName } from "./job-runs";
import { membershipsForUser, tenantIds, tenantPublicBySlug, type PublicTenant } from "./lookup";
import { assertSafeAppRole, UnsafeDatabaseRoleError } from "./role-guard";

export type { JobName, PublicTenant, Tx };
export type { Database } from "./client";
export { ClosedTransactionError, isClosedTransactionError, TenantIdError } from "./client";

let ready: Promise<Database> | undefined;

/**
 * Connects and checks the role on first use. Parallel callers share one attempt. Only an unsafe
 * role is remembered (it won't fix itself); after any other failure, such as the database being
 * unreachable for a moment, that pool is closed and the next call tries again.
 */
function appDatabase(): Promise<Database> {
  if (!ready) {
    const db = createDatabase(env.DATABASE_URL, { max: 5 });
    const attempt = assertSafeAppRole(db.pool).then(
      () => db,
      async (error: unknown) => {
        if (!(error instanceof UnsafeDatabaseRoleError)) {
          if (ready === attempt) ready = undefined;
          await db.end().catch(() => undefined);
        }
        console.error(error instanceof Error ? error.message : "Database role check failed.");
        throw error;
      },
    );
    ready = attempt;
  }
  return ready;
}

export async function withTenant<T>(tenantId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return (await appDatabase()).withTenant(tenantId, fn);
}

export async function lookupTenantBySlug(slug: string): Promise<PublicTenant | null> {
  return tenantPublicBySlug((await appDatabase()).pool, slug);
}

export async function lookupMembershipsForUser(userId: string) {
  return membershipsForUser((await appDatabase()).pool, userId);
}

/** Every tenant's ID, for the scheduled jobs: each then runs inside its own withTenant. */
export async function lookupTenantIds(): Promise<string[]> {
  return tenantIds((await appDatabase()).pool);
}

/** The scheduled jobs' own log (job_runs has no tenant and no row security: counts only). */
export const jobLog = {
  start: async (job: JobName, at: Date) => startJobRun((await appDatabase()).pool, job, at),
  finish: async (id: string, result: Parameters<typeof finishJobRun>[2]) =>
    finishJobRun((await appDatabase()).pool, id, result),
};

/** The nightly reset's tidy of job_runs and rate_limits. */
export async function tidyTables(now: Date): Promise<void> {
  await tidyGlobalTables((await appDatabase()).pool, now);
}

/**
 * The checked app pool, for Better Auth's global tables (users, sessions, verifications, rate
 * limits: no tenant_id, no row security). src/lib/auth only; lint (no-auth-pool) keeps it there.
 * Tenant data still goes through withTenant.
 */
export async function authPool() {
  return (await appDatabase()).pool;
}
