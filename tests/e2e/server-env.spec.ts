// The app server must hold the app role's URL only. Reads the real environment of the running
// server processes (Linux /proc) started by Playwright's webServer.
import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

function serverEnvironments(): { pid: string; cmd: string; env: string[] }[] {
  const out = [];
  for (const pid of readdirSync("/proc").filter((p) => /^\d+$/.test(p))) {
    try {
      const env = readFileSync(`/proc/${pid}/environ`, "utf8").split("\0");
      const cmd = readFileSync(`/proc/${pid}/cmdline`, "utf8").replaceAll("\0", " ");
      // The next processes with-db starts. Playwright's `sh -c` wrapper and with-db.mjs itself
      // hold the runner's environment (with-db removes the owner URL for its child).
      const wrapper = cmd.startsWith("/bin/sh") || cmd.includes("with-db.mjs");
      if (env.includes("PORT=3200") && /next/.test(cmd) && !wrapper) out.push({ pid, cmd, env });
    } catch {
      // Another user's process, or one that just ended.
    }
  }
  return out;
}

test("the app server has DATABASE_URL and not DATABASE_ADMIN_URL", async ({ request }) => {
  test.skip(process.platform !== "linux", "reads /proc");
  expect((await request.get("/b/juniper-row")).status()).toBe(200);
  const servers = serverEnvironments();
  expect(servers.length, "found the next start process").toBeGreaterThan(0);
  for (const s of servers) {
    expect(
      s.env.some((e) => e.startsWith("DATABASE_URL=postgres")),
      s.cmd,
    ).toBe(true);
    expect(
      // Names only, so a failure never prints a password.
      s.env.filter((e) => e.startsWith("DATABASE_ADMIN_URL=")).map((e) => e.split("=")[0]),
      s.cmd,
    ).toEqual([]);
  }
});
