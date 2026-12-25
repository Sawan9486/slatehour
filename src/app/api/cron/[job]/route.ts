// The scheduled jobs, called by .github/workflows/schedules.yml. POST only: with no other method
// exported, Next answers 405 to the rest. Logic in src/lib/jobs.
import { env } from "@/env";
import { appJobs } from "@/lib/jobs/app-jobs";
import { handleCron } from "@/lib/jobs/handle-cron";

export const dynamic = "force-dynamic";
/** Seconds. A batch takes a few; the nightly reset is the long one. */
export const maxDuration = 60;

export async function POST(request: Request, { params }: { params: Promise<{ job: string }> }) {
  const { job } = await params;
  const r = await handleCron(request, job, { secret: env.CRON_SECRET, jobs: appJobs });
  return Response.json(r.body, { status: r.status, headers: { "cache-control": "no-store" } });
}
