// Every scheduled job runs through runJob (PRD F11.6, ARCHITECTURE section 5): a job_runs row at
// the start, then how it ended. Errors are logged and stored as a code or a count, never as the
// error's own text (Postgres quotes row data in it).

import { jobLog, lookupTenantIds, withTenant, type JobName, type Tx } from "@/lib/db";

/** The way into every tenant. Tests pass their own database; the app uses the app role's. */
export type EveryTenant = {
  tenantIds: () => Promise<string[]>;
  withTenant: <T>(tenantId: string, fn: (tx: Tx) => Promise<T>) => Promise<T>;
};

export const appTenants: EveryTenant = { tenantIds: lookupTenantIds, withTenant };

/** A job that did part of its work. The message holds counts only, so it may be stored. */
export class JobFailure extends Error {
  readonly processed: number;
  constructor(message: string, processed: number) {
    super(message);
    this.name = "JobFailure";
    this.processed = processed;
  }
}

/** A short code for a log line: the Postgres (or Node) code under any wrapper, else the name. */
export function errorCode(error: unknown): string {
  for (let e: unknown = error, i = 0; e && i < 4; i += 1) {
    if (typeof e === "object" && "code" in e && typeof e.code === "string") return e.code;
    e = typeof e === "object" && "cause" in e ? e.cause : undefined;
  }
  return error instanceof Error ? error.name : "unknown";
}

export type JobResult = { processed: number; more: boolean };
export type JobOutcome = ({ ok: true } & JobResult) | { ok: false };
export type JobLog = typeof jobLog;

export async function runJob(
  job: JobName,
  fn: () => Promise<JobResult>,
  log: JobLog = jobLog,
  clock: () => Date = () => new Date(),
): Promise<JobOutcome> {
  const id = await log.start(job, clock());
  try {
    const { processed, more } = await fn();
    await log.finish(id, { ok: true, processed, error: null, at: clock() });
    return { ok: true, processed, more };
  } catch (error) {
    const known = error instanceof JobFailure;
    const text = known ? error.message : `Failed (${errorCode(error)}).`;
    console.error(`Job ${job}: ${text}`);
    await log
      .finish(id, { ok: false, processed: known ? error.processed : 0, error: text, at: clock() })
      .catch(() => console.error(`Job ${job}: its job_runs row couldn't be finished.`));
    return { ok: false };
  }
}
