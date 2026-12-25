// scripts/call-job.sh against a small server on this machine, and the workflow that calls it.
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const SECRET = "test-cron-secret-0123456789abcdef0123456789";

type Seen = { method?: string; url?: string; authorization?: string };
let server: Server;
let base = "";
let seen: Seen[] = [];
let answers: { status: number; body: string }[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push({ method: req.method, url: req.url, authorization: req.headers.authorization });
    const a = answers.shift() ?? { status: 200, body: '{"ok":true,"processed":0,"more":false}' };
    res.writeHead(a.status, a.status === 302 ? { location: `${base}/elsewhere` } : {}).end(a.body);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise((r) => server.close(r)));
beforeEach(() => {
  seen = [];
  answers = [];
});

function call(env: Record<string, string>): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(
      path.join(root, "scripts/call-job.sh"),
      { env: { PATH: process.env.PATH, RETRY_DELAY: "0", ...env } as unknown as NodeJS.ProcessEnv },
      (error, stdout, stderr) =>
        resolve({ code: error ? Number(error.code) : 0, out: stdout + stderr }),
    );
  });
}
const more = { status: 200, body: '{"ok":true,"processed":50,"more":true}' };
const good = () => ({ JOB: "reminders", APP_URL: `${base}/`, CRON_SECRET: SECRET });

describe("call-job.sh", () => {
  it("posts with the secret and repeats while more is waiting", async () => {
    answers = [more, more];
    const r = await call(good());
    expect(r.code).toBe(0);
    expect(seen).toEqual(
      Array.from({ length: 3 }, () => ({
        method: "POST",
        url: "/api/cron/reminders",
        authorization: `Bearer ${SECRET}`,
      })),
    );
    expect(r.out).not.toContain(SECRET);
  });

  it("stops after 5 calls", async () => {
    answers = Array.from({ length: 9 }, () => more);
    const r = await call(good());
    expect(r.code).toBe(0);
    expect(seen).toHaveLength(5);
    expect(r.out).toContain("the next scheduled run carries on");
  });

  it.each([401, 404, 302])("fails on HTTP %i, follows nothing and prints no secret", async (s) => {
    answers = [{ status: s, body: "private words" }];
    const r = await call(good());
    expect(r.code).toBe(1);
    expect(r.out).toContain(`HTTP ${s}`);
    expect(r.out).not.toMatch(/private words|test-cron-secret/);
    expect(seen).toHaveLength(1);
  });

  it("tries a server error again, then fails", async () => {
    answers = Array.from({ length: 3 }, () => ({ status: 500, body: "{}" }));
    expect((await call(good())).code).toBe(1);
    expect(seen).toHaveLength(3);
  });

  it.each([
    [{ JOB: "drop-everything" }, "JOB must be"],
    [{ APP_URL: "http://slatehour.example.com" }, "APP_URL must be the https"],
    [{ APP_URL: "http://localhost.evil.example" }, "APP_URL must be the https"],
    [{ CRON_SECRET: "" }, "CRON_SECRET is not set"],
    [{ CRON_SECRET: 'a"\nurl = "http://x"' }, "characters it shouldn't"],
  ])("refuses %o before calling anything", async (bad, message) => {
    const r = await call({ ...good(), ...bad });
    expect(r.code).toBe(2);
    expect(r.out).toContain(message);
    expect(seen).toEqual([]);
  });
});

describe("schedules.yml", () => {
  const yml = readFileSync(path.join(root, ".github/workflows/schedules.yml"), "utf8");
  it("runs hourly at :17 and nightly at 09:00 UTC, and by hand for each job", () => {
    const crons = [...yml.matchAll(/- cron: "([^"]+)"/g)].map((m) => m[1]);
    expect(crons).toEqual(["17 * * * *", "0 9 * * *"]);
    // Each schedule line is one the step knows how to answer.
    for (const c of crons) expect(yml).toContain(`"${c}") jobs=`);
    expect(yml).toContain("options: [reminders, expire-holds, reset-demo]");
  });
  it("passes the secrets by environment only, with read-only permissions", () => {
    const [, script] = yml.split("run: |");
    expect(script).not.toContain("${{");
    expect(yml).toMatch(/permissions:\n  contents: read\n/);
  });
  it("is the only scheduler", () => {
    expect(existsSync(path.join(root, "vercel.json"))).toBe(false);
  });
});
