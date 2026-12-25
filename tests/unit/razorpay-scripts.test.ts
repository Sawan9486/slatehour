// @vitest-environment node
// pnpm razorpay:keys (on a temporary file), pnpm razorpay:check and the
// local pay page, against a fake Razorpay. No network, no real keys.
import { execFile } from "node:child_process";
import { createHmac } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  checkKeyId,
  checkKeySecret,
  KeyInputError,
  readValue,
  saveRazorpayKeys,
  setValues,
} from "../../scripts/lib/env-file";
import { createPayServer } from "../../scripts/lib/pay-server";
import {
  call,
  credentialsFrom,
  signatureMatches,
  type Fetch,
} from "../../scripts/lib/razorpay-api";
import { report, runChecks } from "../../scripts/lib/razorpay-check";

const root = path.resolve(import.meta.dirname, "../..");
const KEY_ID = "rzp_test_AbCdEf123456";
const SECRET = "s3cretValueForTests0123";
const creds = { keyId: KEY_ID, keySecret: SECRET };

describe("key checks", () => {
  it("refuses a live key by name, and anything that isn't rzp_test_", () => {
    for (const live of ["rzp_live_AbCdEf123456", " RZP_LIVE_x ", "\trzp_live_abc"]) {
      expect(() => checkKeyId(live)).toThrow(/live key/);
    }
    expect(() => checkKeyId("AbCdEf123456")).toThrow(/starting rzp_test_/);
    expect(() => checkKeyId("rzp_test_abc def")).toThrow(KeyInputError);
    expect(checkKeyId(`  ${KEY_ID}\n`)).toBe(KEY_ID);
    expect(() => checkKeySecret("   ")).toThrow(/empty/);
    expect(() => checkKeySecret("has space inside")).toThrow(KeyInputError);
    expect(checkKeySecret(` ${SECRET} `)).toBe(SECRET);
  });

  it("error messages never quote what was typed", () => {
    for (const bad of ["rzp_live_Secret987654", "rzp_test_weird!chars", "bad secret here"]) {
      try {
        checkKeyId(bad);
      } catch (e) {
        expect((e as Error).message).not.toContain(bad.trim());
      }
    }
  });
});

describe("env file editing", () => {
  it("replaces its own lines in place and leaves every other line as it was", () => {
    const before = [
      "# local settings",
      "NEXT_PUBLIC_APP_URL=http://localhost:3000",
      "export RAZORPAY_KEY_ID=rzp_test_old",
      "",
      "OTHER=keep me",
      "RAZORPAY_KEY_ID=rzp_test_dupe",
      "",
    ].join("\n");
    const after = setValues(before, { RAZORPAY_KEY_ID: KEY_ID, RAZORPAY_KEY_SECRET: SECRET });
    expect(after.split("\n")).toEqual([
      "# local settings",
      "NEXT_PUBLIC_APP_URL=http://localhost:3000",
      `export RAZORPAY_KEY_ID=${KEY_ID}`,
      "",
      "OTHER=keep me",
      `RAZORPAY_KEY_ID=${KEY_ID}`,
      `RAZORPAY_KEY_SECRET=${SECRET}`,
      "",
    ]);
    expect(setValues("A=1\r\nB=2\r\n", { B: "3" })).toBe("A=1\r\nB=3\r\n");
    expect(setValues("", { A: "1" })).toBe("A=1\n");
    expect(() => setValues("", { A: "two words" })).toThrow(/A has a character/);
  });

  it("reads a value, quoted or not, and treats an empty one as missing", () => {
    expect(readValue('X="abc"\n', "X")).toBe("abc");
    expect(readValue("X=\n", "X")).toBeNull();
    expect(readValue("# X=abc\n", "X")).toBeNull();
    expect(readValue("XY=1\n", "X")).toBeNull();
  });
});

describe("saveRazorpayKeys on a temporary file", () => {
  const dir = () => mkdtempSync(path.join(tmpdir(), "slatehour-keys-"));

  it("writes the keys at mode 600, keeps other lines, and generates a webhook secret once", () => {
    const d = dir();
    const file = path.join(d, ".env.local");
    writeFileSync(file, "# mine\nDATABASE_URL=postgres://x\n", { mode: 0o644 });
    expect(saveRazorpayKeys(file, KEY_ID, SECRET)).toEqual({ generatedWebhookSecret: true });
    const text = readFileSync(file, "utf8");
    expect(text.startsWith("# mine\nDATABASE_URL=postgres://x\n")).toBe(true);
    expect(readValue(text, "RAZORPAY_KEY_ID")).toBe(KEY_ID);
    expect(readValue(text, "RAZORPAY_KEY_SECRET")).toBe(SECRET);
    const webhook = readValue(text, "RAZORPAY_WEBHOOK_SECRET");
    expect(webhook).toMatch(/^[0-9a-f]{64}$/);
    expect(statSync(file).mode & 0o777).toBe(0o600);

    // Entering new keys keeps the webhook secret already there.
    expect(saveRazorpayKeys(file, "rzp_test_Second1234", "another0Secret99")).toEqual({
      generatedWebhookSecret: false,
    });
    const again = readFileSync(file, "utf8");
    expect(readValue(again, "RAZORPAY_WEBHOOK_SECRET")).toBe(webhook);
    expect(readValue(again, "RAZORPAY_KEY_ID")).toBe("rzp_test_Second1234");
    expect(readdirSync(d)).toEqual([".env.local"]); // no temp file left
  });

  it("creates the file when there is none", () => {
    const file = path.join(dir(), ".env.local");
    saveRazorpayKeys(file, KEY_ID, SECRET);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readValue(readFileSync(file, "utf8"), "RAZORPAY_KEY_ID")).toBe(KEY_ID);
  });

  it("refuses a live key or a bad secret without touching the file", () => {
    const file = path.join(dir(), ".env.local");
    writeFileSync(file, "A=1\n");
    expect(() => saveRazorpayKeys(file, "rzp_live_AbCdEf123456", SECRET)).toThrow(/live key/);
    expect(() => saveRazorpayKeys(file, KEY_ID, "")).toThrow(/empty/);
    expect(readFileSync(file, "utf8")).toBe("A=1\n");
  });

  it("refuses to write through a symbolic link", () => {
    const d = dir();
    writeFileSync(path.join(d, "target"), "A=1\n");
    symlinkSync(path.join(d, "target"), path.join(d, ".env.local"));
    expect(() => saveRazorpayKeys(path.join(d, ".env.local"), KEY_ID, SECRET)).toThrow(/symbolic/);
    expect(readFileSync(path.join(d, "target"), "utf8")).toBe("A=1\n");
  });

  it("the script refuses to run without a terminal, and writes nothing", async () => {
    const run = promisify(execFile)(
      process.execPath,
      ["--import", "./scripts/ts-hooks.mjs", "scripts/razorpay-keys.ts"],
      { cwd: root, env: { PATH: process.env.PATH ?? "", NODE_ENV: "test" } },
    );
    await expect(run).rejects.toMatchObject({ code: 2, stderr: expect.stringContaining("ssh -t") });
  }, 30_000);
});

/** A fake Razorpay: routes by method and path, records calls. */
function fakeRazorpay(routes: Record<string, (body: unknown) => [number, unknown]>) {
  const calls: { method: string; path: string; body: unknown; auth: string }[] = [];
  const impl: Fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const auth = new Headers(init?.headers).get("authorization") ?? "";
    calls.push({ method, path: url.pathname.replace("/v1", ""), body, auth });
    const route = Object.entries(routes).find(([k]) => {
      const [m, p] = k.split(" ");
      return m === method && new RegExp(`^${p}$`).test(url.pathname.replace("/v1", ""));
    });
    if (!route)
      return new Response(JSON.stringify({ message: "no Route matched" }), { status: 404 });
    const [status, json] = route[1](body);
    return new Response(JSON.stringify(json), { status });
  };
  return { impl, calls };
}

const badCurrency = {
  error: {
    code: "BAD_REQUEST_ERROR",
    description: "currency: validation_failure: BAD_REQUEST_INVALID_CURRENCY",
    field: "currency",
    source: "NA",
    reason: "NA",
  },
};

describe("the API client", () => {
  it("sends Basic auth and returns Razorpay's error code and description", async () => {
    const { impl, calls } = fakeRazorpay({ "POST /orders": () => [400, badCurrency] });
    const r = await call(creds, "POST", "/orders", { amount: 500 }, impl);
    expect(calls[0]!.auth).toBe(`Basic ${Buffer.from(`${KEY_ID}:${SECRET}`).toString("base64")}`);
    expect(r).toEqual({
      ok: false,
      error: {
        status: 400,
        code: "BAD_REQUEST_ERROR",
        description: "currency: validation_failure: BAD_REQUEST_INVALID_CURRENCY",
        field: "currency",
        reason: undefined,
      },
    });
    const notFound = await call(creds, "GET", "/nowhere", undefined, impl);
    expect(notFound).toMatchObject({ ok: false, error: { status: 404, code: "HTTP_404" } });
    const down = await call(creds, "GET", "/x", undefined, async () => {
      throw new Error(`ECONNRESET ${SECRET}`);
    });
    expect(down).toEqual({
      ok: false,
      error: { status: 0, code: "NETWORK_ERROR", description: "Razorpay could not be reached." },
    });
  });

  it("reads the keys from the environment and refuses a live one", () => {
    expect(credentialsFrom({ RAZORPAY_KEY_ID: KEY_ID, RAZORPAY_KEY_SECRET: SECRET })).toEqual(
      creds,
    );
    expect(() => credentialsFrom({})).toThrow(/pnpm razorpay:keys/);
    expect(() =>
      credentialsFrom({ RAZORPAY_KEY_ID: "rzp_live_AbCdEf123456", RAZORPAY_KEY_SECRET: SECRET }),
    ).toThrow(/live key/);
  });

  it("checks Checkout's signature: HMAC SHA-256 of order|payment with the secret", () => {
    const sig = createHmac("sha256", SECRET).update("order_1|pay_1").digest("hex");
    expect(signatureMatches(SECRET, "order_1", "pay_1", sig)).toBe(true);
    expect(signatureMatches(SECRET, "order_1", "pay_2", sig)).toBe(false);
    expect(signatureMatches("other", "order_1", "pay_1", sig)).toBe(false);
    expect(signatureMatches(SECRET, "order_1", "pay_1", "not-hex")).toBe(false);
  });
});

describe("pnpm razorpay:check", () => {
  it("creates a USD order, a USD plan and a subscription, each tagged app=slatehour", async () => {
    const { impl, calls } = fakeRazorpay({
      "POST /orders": () => [
        200,
        { id: "order_A", amount: 500, currency: "USD", status: "created" },
      ],
      "POST /plans": () => [200, { id: "plan_B", item: { amount: 1900, currency: "USD" } }],
      "POST /subscriptions": () => [200, { id: "sub_C", status: "created", plan_id: "plan_B" }],
    });
    const steps = await runChecks(creds, impl);
    expect(steps.map((s) => s.outcome)).toEqual(["PASS", "PASS", "PASS"]);
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      "POST /orders",
      "POST /plans",
      "POST /subscriptions",
    ]);
    expect(calls[0]!.body).toMatchObject({ amount: 500, currency: "USD" });
    expect(calls[1]!.body).toMatchObject({
      period: "monthly",
      interval: 1,
      item: { currency: "USD" },
    });
    expect(calls[2]!.body).toMatchObject({ plan_id: "plan_B", total_count: 12 });
    for (const c of calls) expect(c.body).toMatchObject({ notes: { app: "slatehour" } });
    expect(report(steps)).toContain("PASS  Subscription on the plan   sub_C, created");
  });

  it("reports Razorpay's error, skips the subscription without a plan, and never prints keys", async () => {
    const { impl, calls } = fakeRazorpay({
      "POST /orders": () => [400, badCurrency],
      "POST /plans": () => [400, badCurrency],
    });
    const steps = await runChecks(creds, impl);
    expect(steps.map((s) => s.outcome)).toEqual(["FAIL", "FAIL", "SKIP"]);
    expect(calls).toHaveLength(2);
    const text = report(steps);
    expect(text).toContain(
      "FAIL  USD order ($5.00)          HTTP 400 BAD_REQUEST_ERROR: currency: validation_failure: BAD_REQUEST_INVALID_CURRENCY (field currency)",
    );
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain(KEY_ID);
  });
});

describe("the local pay page", () => {
  async function serve(routes: Parameters<typeof fakeRazorpay>[0]) {
    const fake = fakeRazorpay(routes);
    const lines: string[] = [];
    const server = createPayServer(creds, { fetchImpl: fake.impl, log: (l) => lines.push(l) });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    const post = async (p: string, body: unknown, origin = `http://localhost:${port}`) => {
      const r = await fetch(`http://127.0.0.1:${port}${p}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin },
        body: JSON.stringify(body),
      });
      return { status: r.status, body: (await r.json()) as Record<string, unknown> };
    };
    return { fake, lines, server, port, post };
  }

  const order = {
    id: "order_P",
    amount: 500,
    currency: "USD",
    status: "created",
    notes: { app: "slatehour" },
  };
  const payment = (over: Record<string, unknown> = {}) => ({
    id: "pay_Q",
    order_id: "order_P",
    amount: 500,
    currency: "USD",
    status: "captured",
    method: "card",
    international: true,
    captured: true,
    amount_refunded: 0,
    refund_status: null,
    contact: "+15125550123",
    ...over,
  });
  const sig = (o: string, p: string) =>
    createHmac("sha256", SECRET).update(`${o}|${p}`).digest("hex");

  it("pays, captures an authorised payment, refunds, and only with this page's origin", async () => {
    let state = "authorized";
    const { fake, lines, server, port, post } = await serve({
      "POST /orders": () => [200, order],
      "GET /orders/order_P": () => [200, order],
      "GET /payments/pay_Q": () => [
        200,
        payment({ status: state, captured: state !== "authorized" }),
      ],
      "POST /payments/pay_Q/capture": () => ((state = "captured"), [200, payment()]),
      "POST /payments/pay_Q/refund": () => [
        200,
        { id: "rfnd_R", status: "processed", amount: 500 },
      ],
    });
    try {
      const page = await (await fetch(`http://127.0.0.1:${port}/`)).text();
      expect(page).toContain(KEY_ID); // public, for Checkout
      expect(page).not.toContain(SECRET);

      expect((await post("/api/order", {}, "https://evil.example")).status).toBe(403);
      const o = await post("/api/order", {});
      expect(o.body).toMatchObject({ orderId: "order_P", amount: 500, currency: "USD" });

      const bad = await post("/api/verify", {
        razorpay_order_id: "order_P",
        razorpay_payment_id: "pay_Q",
        razorpay_signature: sig("order_P", "pay_other"),
      });
      expect(bad).toEqual({ status: 400, body: { error: "The payment signature did not match." } });
      expect((await post("/api/refund", { payment: "pay_Q" })).status).toBe(400); // not verified yet

      const v = await post("/api/verify", {
        razorpay_order_id: "order_P",
        razorpay_payment_id: "pay_Q",
        razorpay_signature: sig("order_P", "pay_Q"),
      });
      expect(v.body).toMatchObject({ signature: "ok", status: "captured", international: true });
      const capture = fake.calls.find((c) => c.path.endsWith("/capture"));
      expect(capture?.body).toEqual({ amount: 500, currency: "USD" });

      const refund = await post("/api/refund", { payment: "pay_Q" });
      expect(refund.status).toBe(200);
      expect(fake.calls.find((c) => c.path.endsWith("/refund"))?.body).toMatchObject({
        notes: { app: "slatehour" },
      });
      expect(lines.join("\n")).toContain("refund   rfnd_R  processed");
      expect(lines.join("\n")).not.toContain(SECRET);
    } finally {
      server.close();
    }
  });

  it("won't verify an order it didn't create, or refund one without the Slatehour marker", async () => {
    const foreign = { ...order, notes: { app: "another-app" } };
    const { server, post, fake } = await serve({
      "POST /orders": () => [200, order],
      "GET /orders/order_P": () => [200, foreign],
      "GET /payments/pay_Q": () => [200, payment()],
    });
    try {
      const other = await post("/api/verify", {
        razorpay_order_id: "order_AnotherApp",
        razorpay_payment_id: "pay_Z",
        razorpay_signature: sig("order_AnotherApp", "pay_Z"),
      });
      expect(other).toEqual({ status: 400, body: { error: "Not an order from this run." } });
      await post("/api/order", {});
      await post("/api/verify", {
        razorpay_order_id: "order_P",
        razorpay_payment_id: "pay_Q",
        razorpay_signature: sig("order_P", "pay_Q"),
      });
      const r = await post("/api/refund", { payment: "pay_Q" });
      expect(r.body).toEqual({ error: "That order isn't marked as Slatehour's; not refunding." });
      expect(fake.calls.some((c) => c.path.endsWith("/refund"))).toBe(false);
    } finally {
      server.close();
    }
  });
});

it("the pay page and key scripts are never part of the app: nothing in src imports scripts/", () => {
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = path.join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (
        /\.(ts|tsx|mjs|js)$/.test(name) &&
        /from ["'][^"']*scripts\//.test(readFileSync(p, "utf8"))
      )
        offenders.push(path.relative(root, p));
    }
  };
  walk(path.join(root, "src"));
  expect(offenders).toEqual([]);
  expect(existsSync(path.join(root, "src/app/razorpay"))).toBe(false);
});
