// A connection the server drops (Neon does this when it sleeps) must not take the process down.
// Each case runs in a child process, so a crash shows as a missing "alive" and a non-zero exit.
import { execFileSync, spawn } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");

async function survives(mode: "idle" | "checked-out") {
  const child = spawn(
    process.execPath,
    ["--import", "./scripts/ts-hooks.mjs", "tests/integration/fixtures/pool-survivor.ts", mode],
    { cwd: root, env: process.env, stdio: ["pipe", "pipe", "pipe"] },
  );
  let out = "";
  let err = "";
  child.stderr.on("data", (d: Buffer) => (err += d.toString()));
  const exited = new Promise<number | null>((resolve) => child.on("exit", resolve));
  const pid = await new Promise<number>((resolve, reject) => {
    child.stdout.on("data", (d: Buffer) => {
      out += d.toString();
      const m = /pid (\d+)/.exec(out);
      if (m) resolve(Number(m[1]));
    });
    void exited.then(() => reject(new Error(`child exited early: ${err}`)));
  });
  // Only a superuser may end another role's backend: done through the container, as the
  // database server would when it restarts or (Neon) suspends.
  const ended = execFileSync(
    "docker",
    [
      "exec",
      "slatehour-db",
      "psql",
      "-X",
      "-At",
      "-U",
      "postgres",
      "-c",
      `select pg_terminate_backend(${pid})`,
    ],
    { encoding: "utf8" },
  ).trim();
  expect(ended).toBe("t");
  child.stdin.write("go\n");
  const code = await exited;
  return { code, out, err };
}

describe("a connection dropped by the server", () => {
  it("while idle in the pool: logged, and the next query gets a new connection", async () => {
    const r = await survives("idle");
    expect(r.out).toContain("alive");
    expect(r.code).toBe(0);
    expect(r.err).toMatch(/connection/i);
    expect(r.err).not.toMatch(/postgres:\/\//);
  });

  it("while checked out by withTenant: that call fails, the process carries on", async () => {
    const r = await survives("checked-out");
    expect(r.out).toContain("query failed as expected");
    expect(r.out).toContain("alive");
    expect(r.code).toBe(0);
    expect(r.err).not.toMatch(/postgres:\/\//);
  });
});
