// The app's database (and its environment) isn't needed: every test passes its own log.
vi.mock("@/lib/db", () => ({ jobLog: {}, lookupTenantIds: vi.fn(), withTenant: vi.fn() }));

import { bearerMatches, handleCron } from "./handle-cron";
import type { JobLog } from "./run-job";

const SECRET = "test-cron-secret-0123456789abcdef0123456789";
const request = (authorization?: string) => ({
  headers: new Headers(authorization === undefined ? {} : { authorization }),
});

function setup(secret: string | undefined = SECRET) {
  const ran: string[] = [];
  const log: JobLog = {
    start: async (job) => (ran.push(`start ${job}`), "id"),
    finish: async (_id, r) => void ran.push(`finish ${r.ok}`),
  };
  const jobs = () => ({
    reminders: async () => (ran.push("reminders"), { processed: 2, more: true }),
    "expire-holds": () => Promise.reject(new Error("secret detail")),
  });
  return { ran, input: { secret, jobs, log } };
}

describe("the job routes' secret (F11.2)", () => {
  it.each([
    ["no header", undefined],
    ["an empty bearer", "Bearer "],
    ["a wrong secret", "Bearer wrong"],
    ["a prefix of it", `Bearer ${SECRET.slice(0, -1)}`],
    ["more than it", `Bearer ${SECRET}x`],
    ["another scheme", `Basic ${SECRET}`],
    ["the secret alone", SECRET],
  ])("%s is a 401 and runs nothing", async (_name, header) => {
    const { ran, input } = setup();
    expect(await handleCron(request(header), "reminders", input)).toEqual({
      status: 401,
      body: { ok: false, error: "UNAUTHORIZED" },
    });
    // An unknown job is a 401 too: nothing is learned without the secret.
    expect((await handleCron(request(header), "nope", input)).status).toBe(401);
    expect(ran).toEqual([]);
  });

  it("refuses everything while no secret is set, an empty one included", () => {
    for (const header of [null, "Bearer ", "Bearer undefined", `Bearer ${SECRET}`]) {
      expect(bearerMatches(header, undefined)).toBe(false);
      expect(bearerMatches(header, "")).toBe(false);
    }
  });

  it("never logs the secret or what was sent", async () => {
    const lines: unknown[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...a) => void lines.push(...a));
    await handleCron(request("Bearer tried-this-one"), "reminders", setup("").input);
    await handleCron(request(`Bearer ${SECRET}`), "expire-holds", setup().input);
    spy.mockRestore();
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join(" ")).not.toMatch(/tried-this-one|test-cron-secret|secret detail/);
  });
});

describe("running a job", () => {
  const good = `Bearer ${SECRET}`;
  it("answers with counts only", async () => {
    const { ran, input } = setup();
    expect(await handleCron(request(good), "reminders", input)).toEqual({
      status: 200,
      body: { ok: true, processed: 2, more: true },
    });
    expect(ran).toEqual(["start reminders", "reminders", "finish true"]);
  });
  it("answers 500 without details when the job fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await handleCron(request(good), "expire-holds", setup().input);
    spy.mockRestore();
    expect(r).toEqual({ status: 500, body: { ok: false, error: "JOB_FAILED" } });
  });
  it.each(["nope", "constructor", "__proto__", "toString"])("%s is a 404", async (job) => {
    expect((await handleCron(request(good), job, setup().input)).status).toBe(404);
  });
});
