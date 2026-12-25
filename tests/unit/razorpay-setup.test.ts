// scripts/razorpay-setup.ts finds Slatehour's own plans by the marker, ignores
// everyone else's (other apps may use the account), creates only what is missing, and never edits or
// deletes. Fake fetch only: nothing reaches Razorpay.
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { BILLING_DEFAULTS } from "../../src/lib/billing/defaults";
import { writeEnvValues } from "../../scripts/lib/env-file";
import { ensurePlans, planSpecs } from "../../scripts/lib/razorpay-setup";

const creds = { keyId: "rzp_test_FAKE0000000", keySecret: "fake_secret" };
const specs = planSpecs({}, BILLING_DEFAULTS);

type Call = { method: string; url: string; body: unknown };
function fakeRazorpay(initial: Record<string, unknown>[]) {
  const plans = [...initial];
  const calls: Call[] = [];
  let n = 0;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method: init.method ?? "GET", url, body });
    const u = new URL(url);
    if (init.method === "GET" && u.pathname === "/v1/plans") {
      const skip = Number(u.searchParams.get("skip"));
      const count = Number(u.searchParams.get("count"));
      return Response.json({ entity: "collection", items: plans.slice(skip, skip + count) });
    }
    if (init.method === "POST" && u.pathname === "/v1/plans") {
      n += 1;
      const plan = {
        id: `plan_New${String(n).padStart(6, "0")}`,
        ...body,
        created_at: 2_000_000_000 + n,
      };
      plans.push(plan);
      return Response.json(plan);
    }
    return Response.json(
      { error: { code: "BAD_REQUEST_ERROR", description: "no" } },
      { status: 400 },
    );
  }) as typeof fetch;
  return { fetchImpl, calls, plans };
}

const otherPlan = (i: number) => ({
  id: `plan_Other${String(i).padStart(6, "0")}`,
  period: "monthly",
  interval: 1,
  item: { amount: 250_000, currency: "INR" },
  notes: i % 2 ? [] : { app: "another-app", plan: "studio" },
  created_at: 1_700_000_000 + i,
});

describe("razorpay-setup", () => {
  it("reads INR at about the list prices by default, and the environment's values when set", () => {
    expect(specs.map((s) => [s.key, s.amount, s.currency])).toEqual([
      ["studio", 250_000, "INR"],
      ["practice", 680_000, "INR"],
    ]);
    const usd = planSpecs(
      { BILLING_CURRENCY: "usd", BILLING_AMOUNT_STUDIO: "2900", BILLING_AMOUNT_PRACTICE: "7900" },
      BILLING_DEFAULTS,
    );
    expect(usd.map((s) => [s.amount, s.currency])).toEqual([
      [2900, "USD"],
      [7900, "USD"],
    ]);
    expect(() => planSpecs({ BILLING_AMOUNT_STUDIO: "12.5" }, BILLING_DEFAULTS)).toThrow();
  });

  it("ignores other apps' plans (across pages), creates its own once, and finds them next time", async () => {
    const f = fakeRazorpay(Array.from({ length: 130 }, (_, i) => otherPlan(i)));
    const first = await ensurePlans(creds, specs, f.fetchImpl);
    expect(first.ok && first.data.map((o) => o.created)).toEqual([true, true]);
    const made = f.calls.filter((c) => c.method === "POST");
    expect(made.map((c) => c.body)).toEqual([
      expect.objectContaining({
        period: "monthly",
        interval: 1,
        notes: { app: "slatehour", plan: "studio" },
        item: expect.objectContaining({ amount: 250_000, currency: "INR" }),
      }),
      expect.objectContaining({
        notes: { app: "slatehour", plan: "practice" },
        item: expect.objectContaining({ amount: 680_000, currency: "INR" }),
      }),
    ]);
    // Two pages were read (130 other plans).
    expect(
      f.calls.filter((c) => c.method === "GET").map((c) => new URL(c.url).searchParams.get("skip")),
    ).toEqual(["0", "100"]);

    const second = await ensurePlans(creds, specs, f.fetchImpl);
    expect(second.ok && second.data).toEqual([
      { key: "studio", id: first.ok ? first.data[0]!.id : "", created: false },
      { key: "practice", id: first.ok ? first.data[1]!.id : "", created: false },
    ]);
    expect(
      f.calls.every(
        (c) => c.method === "GET" || (c.method === "POST" && c.url.endsWith("/v1/plans")),
      ),
    ).toBe(true);
  });

  it("makes a new plan when the amount or currency changed, leaving the old one alone", async () => {
    const f = fakeRazorpay([
      {
        id: "plan_OldStudio01",
        period: "monthly",
        interval: 1,
        item: { amount: 199_900, currency: "INR" },
        notes: { app: "slatehour", plan: "studio" },
      },
    ]);
    const r = await ensurePlans(creds, specs, f.fetchImpl);
    expect(r.ok && r.data[0]!.created).toBe(true);
    expect(f.plans.find((p) => p.id === "plan_OldStudio01")).toBeTruthy();
  });

  it("stops at the first Razorpay error", async () => {
    const fetchImpl = (async () =>
      Response.json(
        { error: { code: "BAD_REQUEST_ERROR", description: "Authentication failed" } },
        { status: 401 },
      )) as unknown as typeof fetch;
    const r = await ensurePlans(creds, specs, fetchImpl);
    expect(r).toMatchObject({ ok: false, error: { status: 401, code: "BAD_REQUEST_ERROR" } });
  });

  it("writes the plan IDs and keeps every other line, at mode 600", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "slatehour-setup-"));
    const file = path.join(dir, ".env.local");
    writeFileSync(
      file,
      "# keys\nRAZORPAY_KEY_ID=rzp_test_X\nRAZORPAY_PLAN_STUDIO=plan_Old0000001\n",
    );
    writeEnvValues(file, {
      RAZORPAY_PLAN_STUDIO: "plan_New0000001",
      RAZORPAY_PLAN_PRACTICE: "plan_New0000002",
    });
    expect(readFileSync(file, "utf8")).toBe(
      "# keys\nRAZORPAY_KEY_ID=rzp_test_X\nRAZORPAY_PLAN_STUDIO=plan_New0000001\nRAZORPAY_PLAN_PRACTICE=plan_New0000002\n",
    );
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });
});
