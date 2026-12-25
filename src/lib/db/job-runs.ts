// job_runs and the clean-up of the other tables without a tenant (no row security, counts only).
// The scheduled jobs write here through src/lib/db; nothing about a tenant is ever stored.

import type pg from "pg";
import type { JOBS } from "./values";

export type JobName = (typeof JOBS)[number];

export async function startJobRun(pool: pg.Pool, job: JobName, at: Date): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    "insert into job_runs (job, started_at) values ($1, $2) returning id",
    [job, at],
  );
  return rows[0]!.id;
}

export async function finishJobRun(
  pool: pg.Pool,
  id: string,
  result: { ok: boolean; processed: number; error: string | null; at: Date },
): Promise<void> {
  await pool.query(
    "update job_runs set finished_at = $2, ok = $3, processed = $4, error = $5 where id = $1",
    [id, result.at, result.ok, result.processed, result.error],
  );
}

/** The nightly tidy of the tables without a tenant: job runs after 30 days, old rate limits. */
export async function tidyGlobalTables(pool: pg.Pool, now: Date): Promise<void> {
  await pool.query("delete from job_runs where started_at < $1::timestamptz - interval '30 days'", [
    now,
  ]);
  // The longest window is an hour.
  await pool.query(
    "delete from rate_limits where window_start < $1::timestamptz - interval '1 day'",
    [now],
  );
}
