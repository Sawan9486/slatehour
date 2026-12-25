// Against the running app: the job routes take POST with the secret and nothing
// else, scripts/call-job.sh runs one, and the outbox shows when each job last ran.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { E2E_CRON_SECRET } from "./fake-razorpay";

const auth = { authorization: `Bearer ${E2E_CRON_SECRET}` };
const post = (request: APIRequestContext, job: string, headers: Record<string, string> = {}) =>
  request.post(`/api/cron/${job}`, { headers });

test("no secret or a wrong one is a 401; GET is a 405; an unknown job is a 404", async ({
  request,
}) => {
  for (const job of ["reminders", "expire-holds", "reset-demo"]) {
    expect((await post(request, job)).status(), job).toBe(401);
    expect((await post(request, job, { authorization: "Bearer nope" })).status(), job).toBe(401);
    expect((await request.get(`/api/cron/${job}`, { headers: auth })).status(), job).toBe(405);
  }
  expect((await post(request, "unknown", auth)).status()).toBe(404);
});

test("the script runs a job and the outbox says when", async ({ page, request }) => {
  const res = await post(request, "expire-holds", auth);
  expect(res.status()).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, more: false });

  const out = execFileSync(path.resolve(import.meta.dirname, "../../scripts/call-job.sh"), {
    env: {
      ...process.env,
      JOB: "reminders",
      APP_URL: "http://localhost:3200",
      CRON_SECRET: E2E_CRON_SECRET,
    },
  }).toString();
  expect(out).toMatch(/^reminders, run 1: \{"ok":true/);
  expect(out).not.toContain(E2E_CRON_SECRET);

  await page.setExtraHTTPHeaders({ "x-forwarded-for": "198.51.100.241" });
  await page.goto("/signin?next=/dashboard/juniper-row/outbox");
  await page.getByRole("button", { name: /Sign in as Dana/ }).click();
  await page.waitForURL((url) => url.pathname === "/dashboard/juniper-row/outbox");
  await expect(page.getByText(/^Reminders ran (just now|1 min ago) · \d+ sent$/)).toBeVisible();
  await expect(page.getByText(/^Expire holds ran (just now|1 min ago)$/)).toBeVisible();
});
