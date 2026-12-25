import { EnvError, parseEnv } from "./env-schema";

const base = {
  NEXT_PUBLIC_APP_URL: "http://localhost:3200",
  DATABASE_URL: "postgres://fake_role:fake-password@db.invalid:5432/fake",
  BETTER_AUTH_SECRET: "fake-secret-for-tests-0123456789abcdef",
};

function problemsFor(source: Record<string, string | undefined>): string[] {
  try {
    parseEnv(source);
  } catch (e) {
    if (e instanceof EnvError) return e.problems;
    throw e;
  }
  return [];
}

describe("parseEnv", () => {
  it("accepts the minimum (app URL, database URL, auth secret) and applies defaults", () => {
    const env = parseEnv(base);
    expect(env.NEXT_PUBLIC_APP_URL).toBe("http://localhost:3200");
    expect(env.EMAIL_DELIVERY).toBe("outbox");
    expect(env.DEMO_MODE).toBe(false);
    expect(env.RESEND_API_KEY).toBeUndefined();
  });

  it("names each missing required variable", () => {
    const problems = problemsFor({});
    expect(problems).toHaveLength(3);
    expect(problems[0]).toMatch(/^NEXT_PUBLIC_APP_URL /);
    expect(problems[1]).toMatch(/^DATABASE_URL is required/);
    expect(problems[2]).toMatch(/^BETTER_AUTH_SECRET is required/);
  });

  it("rejects a database URL that isn't postgres:// without printing it", () => {
    const problems = problemsFor({ ...base, DATABASE_URL: "mysql://fake:secretish@x/y" });
    expect(problems).toEqual(["DATABASE_URL must be a postgres:// URL"]);
    expect(problems.join()).not.toContain("secretish");
  });

  it("leaves DATABASE_ADMIN_URL optional", () => {
    expect(parseEnv(base).DATABASE_ADMIN_URL).toBeUndefined();
  });

  it("treats an empty string as missing", () => {
    expect(problemsFor({ NEXT_PUBLIC_APP_URL: "  " })[0]).toMatch(/^NEXT_PUBLIC_APP_URL /);
  });

  it("rejects a URL that is not a URL without printing it", () => {
    const problems = problemsFor({ NEXT_PUBLIC_APP_URL: "not-a-url-secretish" });
    expect(problems[0]).toMatch(/^NEXT_PUBLIC_APP_URL /);
    expect(problems.join()).not.toContain("secretish");
  });

  it("rejects a live Razorpay key and never prints it", () => {
    const key = "rzp_live_FAKEFAKEFAKE00";
    const problems = problemsFor({ ...base, RAZORPAY_KEY_ID: key });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^RAZORPAY_KEY_ID .*live key/);
    expect(problems.join()).not.toContain("FAKEFAKE");
  });

  it.each([
    ["a leading space", " rzp_live_FAKEFAKEFAKE00"],
    ["surrounding whitespace", "\trzp_live_FAKEFAKEFAKE00 \n"],
    ["upper case", "RZP_LIVE_FAKEFAKEFAKE00"],
    ["mixed case", "Rzp_Live_FAKEFAKEFAKE00"],
  ])("rejects a live Razorpay key with %s", (_label, key) => {
    const problems = problemsFor({ ...base, RAZORPAY_KEY_ID: key });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^RAZORPAY_KEY_ID .*live key/);
    expect(problems.join()).not.toContain("FAKEFAKE");
  });

  it.each([["random-string-FAKEFAKE"], ["rzp_FAKEFAKE"], ["RZP_TEST_FAKEFAKE"]])(
    "rejects a key that isn't a test key (%s) without printing it",
    (key) => {
      const problems = problemsFor({ ...base, RAZORPAY_KEY_ID: key });
      expect(problems).toEqual(["RAZORPAY_KEY_ID must be a Razorpay test key, starting rzp_test_"]);
      expect(problems.join()).not.toContain("FAKEFAKE");
    },
  );

  it("accepts a test Razorpay key, trimmed", () => {
    expect(parseEnv({ ...base, RAZORPAY_KEY_ID: "rzp_test_FAKE0000" }).RAZORPAY_KEY_ID).toBe(
      "rzp_test_FAKE0000",
    );
    expect(parseEnv({ ...base, RAZORPAY_KEY_ID: "  rzp_test_FAKE0000 " }).RAZORPAY_KEY_ID).toBe(
      "rzp_test_FAKE0000",
    );
  });

  it("accepts RAZORPAY_API_URL only on this machine (tests), never printing it", () => {
    expect(
      parseEnv({ ...base, RAZORPAY_API_URL: "http://127.0.0.1:3211/v1" }).RAZORPAY_API_URL,
    ).toBe("http://127.0.0.1:3211/v1");
    const problems = problemsFor({ ...base, RAZORPAY_API_URL: "https://evil.example/FAKEFAKE" });
    expect(problems).toEqual([
      "RAZORPAY_API_URL is for tests only and must point at this machine (127.0.0.1 or localhost)",
    ]);
  });

  it("treats a blank or whitespace-only key as missing", () => {
    expect(parseEnv({ ...base, RAZORPAY_KEY_ID: "   " }).RAZORPAY_KEY_ID).toBeUndefined();
  });

  it("requires OWNER_INBOX when EMAIL_DELIVERY is owner-copy", () => {
    const problems = problemsFor({ ...base, EMAIL_DELIVERY: "owner-copy" });
    expect(problems).toEqual([
      expect.stringMatching(/^OWNER_INBOX is required when EMAIL_DELIVERY/),
    ]);
    expect(
      parseEnv({ ...base, EMAIL_DELIVERY: "owner-copy", OWNER_INBOX: "dev@example.com" })
        .EMAIL_DELIVERY,
    ).toBe("owner-copy");
  });

  it("rejects an unknown EMAIL_DELIVERY value without printing it", () => {
    const problems = problemsFor({ ...base, EMAIL_DELIVERY: "everyone-zzz" });
    expect(problems[0]).toMatch(/^EMAIL_DELIVERY /);
    expect(problems.join()).not.toContain("everyone-zzz");
  });

  it("parses DEMO_MODE as a boolean", () => {
    expect(parseEnv({ ...base, DEMO_MODE: "true" }).DEMO_MODE).toBe(true);
    expect(problemsFor({ ...base, DEMO_MODE: "yes" })[0]).toMatch(/^DEMO_MODE /);
  });

  it("requires a BETTER_AUTH_SECRET of 32 characters or more, without printing it", () => {
    const problems = problemsFor({ ...base, BETTER_AUTH_SECRET: "short-fake-secret" });
    expect(problems).toEqual(["BETTER_AUTH_SECRET must be at least 32 characters"]);
    expect(problems.join()).not.toContain("short-fake");
    expect(problemsFor({ ...base, BETTER_AUTH_SECRET: "   " })).toEqual([
      expect.stringMatching(/^BETTER_AUTH_SECRET is required/),
    ]);
  });

  it("keeps Better Auth telemetry off: unset or 0 only", () => {
    expect(parseEnv(base).BETTER_AUTH_TELEMETRY).toBe("0");
    expect(parseEnv({ ...base, BETTER_AUTH_TELEMETRY: "0" }).BETTER_AUTH_TELEMETRY).toBe("0");
    for (const on of ["1", "true", "yes"]) {
      expect(problemsFor({ ...base, BETTER_AUTH_TELEMETRY: on })).toEqual([
        expect.stringMatching(/^BETTER_AUTH_TELEMETRY must be 0/),
      ]);
    }
  });

  it("in production refuses an http app URL unless the host is this machine", () => {
    const prod = { ...base, NODE_ENV: "production" };
    expect(problemsFor({ ...prod, NEXT_PUBLIC_APP_URL: "http://slatehour.vercel.app" })).toEqual([
      expect.stringMatching(/^NEXT_PUBLIC_APP_URL must use https/),
    ]);
    expect(problemsFor({ ...prod, NEXT_PUBLIC_APP_URL: "https://slatehour.vercel.app" })).toEqual(
      [],
    );
    for (const host of ["localhost:3200", "127.0.0.1:3200", "[::1]:3200"]) {
      expect(problemsFor({ ...prod, NEXT_PUBLIC_APP_URL: `http://${host}` })).toEqual([]);
    }
    // Outside production (dev, tests) http is fine anywhere.
    expect(problemsFor({ ...base, NEXT_PUBLIC_APP_URL: "http://192.168.1.20:3000" })).toEqual([]);
  });
});
