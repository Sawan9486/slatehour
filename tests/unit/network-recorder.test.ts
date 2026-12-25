// @vitest-environment node
// Shows that tests/network-recorder.cjs catches what it is meant to catch, so an empty log in the
// browser tests means "nothing went out", not "the recorder wasn't looking".
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const recorder = path.resolve(import.meta.dirname, "../network-recorder.cjs");

function run(script: string) {
  const dir = mkdtempSync(path.join(tmpdir(), "slatehour-net-"));
  const log = path.join(dir, "network.log");
  try {
    const out = execFileSync(process.execPath, ["--require", recorder, "-e", script], {
      env: { ...process.env, SLATEHOUR_NETWORK_LOG: log },
      encoding: "utf8",
      timeout: 20_000,
    });
    const entries = readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as { kind: string; via?: string; target?: string });
    return { out: out.trim(), entries };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("network recorder", () => {
  it("records and refuses planted outgoing calls of every kind", () => {
    const { out, entries } = run(`
      const results = [];
      const settle = (p) => p.then(() => "ok", (e) => e.code || e.name || "error");
      (async () => {
        results.push(await settle(fetch("http://192.0.2.1/planted")));
        results.push(await settle(fetch("https://example.com/planted")));
        results.push(await settle(require("node:dns").promises.lookup("telemetry.example")));
        results.push(await settle(new Promise((res, rej) => require("node:net").connect(443, "198.51.100.4").on("connect", res).on("error", rej))));
        results.push(await settle(new Promise((res, rej) => require("node:tls").connect({ host: "203.0.113.8", port: 443 }).on("secureConnect", res).on("error", rej))));
        results.push(await settle(new Promise((res, rej) => require("node:dgram").createSocket("udp4").send("x", 53, "192.0.2.53", (e) => e ? rej(e) : res()))));
        console.log(JSON.stringify(results));
      })();
    `);
    const results = JSON.parse(out) as string[];
    expect(results).not.toContain("ok");
    const targets = entries.filter((e) => e.kind === "blocked").map((e) => `${e.via} ${e.target}`);
    expect(targets).toEqual(
      expect.arrayContaining([
        "tcp 192.0.2.1:80",
        "tls example.com:443",
        "dns telemetry.example",
        "tcp 198.51.100.4:443",
        "tls 203.0.113.8:443",
        "udp 192.0.2.53",
      ]),
    );
    expect(entries[0]!.kind).toBe("armed");
  });

  it("lets loopback through and records nothing for it", () => {
    const { out, entries } = run(`
      const server = require("node:http").createServer((q, r) => r.end("hi")).listen(0, "127.0.0.1", async () => {
        const port = server.address().port;
        const a = await (await fetch("http://127.0.0.1:" + port)).text();
        const b = await (await fetch("http://localhost:" + port)).text().catch(() => "v6");
        console.log(a + " " + b);
        server.close();
      });
    `);
    expect(out.startsWith("hi")).toBe(true);
    expect(entries.filter((e) => e.kind === "blocked")).toEqual([]);
  });
});
