// POST /api/cron/{job} (PRD F11.2; ARCHITECTURE sections 5 and 8). The Bearer secret is checked
// before anything else, in constant time, and the request can't change what a job does: no body,
// no query. A wrong or missing secret, or no secret set on the server, is a plain 401.

import { createHash, timingSafeEqual } from "node:crypto";
import type { JobName } from "@/lib/db";
import { runJob, type JobLog, type JobResult } from "./run-job";

export type Jobs = Partial<Record<JobName, () => Promise<JobResult>>>;

const digest = (v: string) => createHash("sha256").update(v).digest();

/** Hashes first, so the comparison takes the same time whatever the lengths. */
export function bearerMatches(header: string | null, secret: string | undefined): boolean {
  const given = /^Bearer (\S{1,512})$/.exec(header ?? "")?.[1] ?? "";
  const same = timingSafeEqual(digest(given), digest(secret ?? ""));
  return same && Boolean(secret) && given.length > 0;
}

export async function handleCron(
  request: Pick<Request, "headers">,
  job: string,
  input: { secret: string | undefined; jobs: () => Jobs; log?: JobLog },
): Promise<{ status: number; body: Record<string, unknown> }> {
  if (!bearerMatches(request.headers.get("authorization"), input.secret)) {
    if (!input.secret) console.error("CRON_SECRET is not set: every scheduled job is refused.");
    return { status: 401, body: { ok: false, error: "UNAUTHORIZED" } };
  }
  const jobs = input.jobs();
  const run = Object.hasOwn(jobs, job) ? jobs[job as JobName] : undefined;
  if (!run) return { status: 404, body: { ok: false, error: "NOT_FOUND" } };
  try {
    const r = await runJob(job as JobName, run, input.log);
    if (r.ok) return { status: 200, body: { ok: true, processed: r.processed, more: r.more } };
  } catch {
    // The run couldn't even be recorded: the database is away.
    console.error("A scheduled job couldn't start.");
  }
  return { status: 500, body: { ok: false, error: "JOB_FAILED" } };
}
