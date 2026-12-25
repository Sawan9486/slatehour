// @vitest-environment node
import { ipSourceFor, withTrustedClientIp, CLIENT_IP_HEADER } from "./client-ip";
import { RefusedRecipientError, resendSender } from "./magic-link-sender";
import { nextForBusiness, safeNextPath } from "./redirect";
import { handleAuthRequest } from "./route";

describe("nextForBusiness", () => {
  it.each([
    ["/dashboard/juniper-row", "/dashboard/juniper-row"],
    ["/dashboard/juniper-row/calendar?view=week", "/dashboard/juniper-row/calendar?view=week"],
    ["/dashboard/stonecrop", "/dashboard"],
    ["/dashboard/stonecrop?x=1", "/dashboard"],
    ["/dashboard", "/dashboard"],
    ["/dashboard/outbox", "/dashboard/outbox"],
    ["/b/stonecrop", "/b/stonecrop"],
  ])("%s for Juniper Row gives %s", (next, expected) => {
    expect(nextForBusiness(next, "juniper-row", ["juniper-row", "stonecrop"])).toBe(expected);
  });
});

describe("safeNextPath", () => {
  it.each([
    "//evil.example",
    "//evil.example/dashboard",
    "/\\evil.example",
    "\\\\evil.example",
    "/\\/evil.example",
    "https://evil.example",
    "http:evil.example",
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "%2F%2Fevil.example",
    "%252F%252Fevil.example",
    "/%5Cevil.example",
    "%2F%5Cevil.example",
    "%6A%61%76%61script:alert(1)",
    "/\t/evil.example",
    "/\n/evil.example",
    "dashboard",
    "",
    "%E0%A4%A",
    "/" + "a".repeat(600),
  ])("refuses %j", (input) => {
    expect(safeNextPath(input)).toBe("/dashboard");
  });

  it("refuses non-strings", () => {
    expect(safeNextPath(undefined)).toBe("/dashboard");
    expect(safeNextPath(["/x"])).toBe("/dashboard");
  });

  it.each([
    ["/dashboard", "/dashboard"],
    ["/dashboard/outbox?day=2026-05-12", "/dashboard/outbox?day=2026-05-12"],
    ["/b/juniper-row#hours", "/b/juniper-row#hours"],
    ["/dashboard/../signin", "/signin"],
  ])("keeps the same-site path %j", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });
});

describe("client IP for rate limits", () => {
  const local = new URL("http://localhost:3200");
  const hosted = new URL("https://slatehour.vercel.app");

  it("picks the source from where the app runs", () => {
    expect(ipSourceFor({ VERCEL: "1" }, hosted)).toBe("vercel");
    expect(ipSourceFor({}, local)).toBe("local");
    expect(ipSourceFor({ VERCEL: undefined }, new URL("http://127.0.0.1:3200"))).toBe("local");
    expect(ipSourceFor({}, hosted)).toBe("none");
  });

  it("drops a client-sent value of our header and sets it only from the trusted one", () => {
    const h = new Headers({
      [CLIENT_IP_HEADER]: "192.0.2.1",
      "x-forwarded-for": "198.51.100.7",
      "x-vercel-forwarded-for": "203.0.113.5",
    });
    expect(withTrustedClientIp(h, "vercel").get(CLIENT_IP_HEADER)).toBe("203.0.113.5");
    expect(withTrustedClientIp(h, "local").get(CLIENT_IP_HEADER)).toBe("198.51.100.7");
    expect(withTrustedClientIp(h, "none").get(CLIENT_IP_HEADER)).toBeNull();
  });

  it("ignores lists and junk", () => {
    for (const v of ["198.51.100.7, 10.0.0.1", "not-an-ip", ""]) {
      const h = new Headers({ "x-forwarded-for": v });
      expect(withTrustedClientIp(h, "local").get(CLIENT_IP_HEADER)).toBeNull();
    }
    expect(
      withTrustedClientIp(new Headers({ "x-forwarded-for": "::1" }), "local").get(CLIENT_IP_HEADER),
    ).toBe("::1");
  });
});

describe("Resend sender", () => {
  const config = (fetchFn: typeof fetch) =>
    resendSender({
      apiKey: "re_fake_key",
      from: "Slatehour <onboarding@resend.dev>",
      ownerInbox: "me@example.com",
      fetch: fetchFn,
    });

  it("makes one POST to Resend, addressed to OWNER_INBOX only", async () => {
    const calls: [string, RequestInit][] = [];
    const send = config((async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch);
    await send({
      to: "ME@example.com",
      url: "http://localhost:3200/api/auth/magic-link/verify?token=t",
    });
    expect(calls).toHaveLength(1);
    const [url, init] = calls[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer re_fake_key");
    const body = JSON.parse(String(init.body));
    expect(body.to).toEqual(["me@example.com"]);
    expect(body.text).toContain("magic-link/verify?token=t");
    expect(body.html).toBeUndefined();
  });

  it("refuses anyone else without calling fetch", async () => {
    let called = false;
    const send = config((async () => {
      called = true;
      return new Response("{}");
    }) as unknown as typeof fetch);
    await expect(send({ to: "someone@example.com", url: "x" })).rejects.toBeInstanceOf(
      RefusedRecipientError,
    );
    expect(called).toBe(false);
  });

  it("fails when Resend refuses, without echoing the link", async () => {
    const send = config(
      (async () => new Response("no", { status: 422 })) as unknown as typeof fetch,
    );
    const error = await send({ to: "me@example.com", url: "SECRET-LINK" }).catch((e: Error) => e);
    expect(String(error)).toContain("422");
    expect(String(error)).not.toContain("SECRET-LINK");
  });
});

describe("auth route", () => {
  const seen: Request[] = [];
  const config = {
    handler: async (r: Request) => {
      seen.push(r);
      return new Response("ok");
    },
    appOrigin: "http://localhost:3200",
    allowed: new Set(["GET /get-session", "POST /sign-out"]),
    ipSource: "local" as const,
  };
  const req = (method: string, path: string, headers: Record<string, string> = {}, body?: string) =>
    new Request(`http://localhost:3200${path}`, { method, headers, body });

  it("404s anything off the list, including other methods for listed paths", async () => {
    for (const [m, p] of [
      ["GET", "/api/auth/sign-up/email"],
      ["POST", "/api/auth/get-session"],
      ["GET", "/api/auth/sign-out"],
      ["GET", "/api/auth"],
      ["GET", "/api/authx/get-session"],
      ["GET", "/api/auth/get-session/"],
      ["GET", "/api/auth/%67et-session"],
    ] as const) {
      expect((await handleAuthRequest(req(m, p), config)).status, `${m} ${p}`).toBe(404);
    }
    expect(seen).toHaveLength(0);
  });

  it("refuses a POST from another origin or none, and an oversized body", async () => {
    for (const origin of [undefined, "https://evil.example", "null"]) {
      const r = await handleAuthRequest(
        req("POST", "/api/auth/sign-out", origin ? { origin } : {}, "{}"),
        config,
      );
      expect(r.status).toBe(403);
    }
    const big = await handleAuthRequest(
      req("POST", "/api/auth/sign-out", { origin: "http://localhost:3200" }, "x".repeat(9000)),
      config,
    );
    expect(big.status).toBe(413);
    expect(seen).toHaveLength(0);
  });

  it("passes allowed requests through with the trusted client IP", async () => {
    const r = await handleAuthRequest(
      req("GET", "/api/auth/get-session", {
        "x-forwarded-for": "198.51.100.9",
        [CLIENT_IP_HEADER]: "192.0.2.1",
      }),
      config,
    );
    expect(r.status).toBe(200);
    expect(seen.at(-1)!.headers.get(CLIENT_IP_HEADER)).toBe("198.51.100.9");
  });
});
