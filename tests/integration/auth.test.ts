// Sign-in, sessions and access, against the real test database as the app role.
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { authOptions, REFUSED_ADDRESS, SESSION_HOURS, type Auth } from "@/lib/auth/auth";
import { DEMO_ACCOUNTS, type DemoAccountKey } from "@/lib/auth/demo-accounts";
import {
  AccessError,
  checkAccess,
  withAccessUsing,
  type AccessDeps,
} from "@/lib/auth/require-role";
import type { Database, Tx } from "@/lib/db/client";
import { membershipsForUser, tenantPublicBySlug } from "@/lib/db/lookup";
import { bookings, memberships } from "@/lib/db/schema";
import { seedDemoTenants } from "@/lib/seed/run";
import {
  APP_ORIGIN,
  OWNER_INBOX,
  TEST_SECRET,
  caller,
  freshIp,
  sessionCookie,
  setCookieHeader,
  testAuth,
} from "./auth-helpers";
import { adminDb, appDb } from "./helpers";

let admin: Database;
let app: Database;
let juniperId: string;
let stonecropId: string;

const tokenOf = (cookie: string) => decodeURIComponent(cookie.split("=")[1]!).split(".")[0]!;

async function sessionRows(token?: string) {
  const { rows } = await admin.pool.query<{
    user_id: string;
    expires_at: Date;
    ip_address: string | null;
    user_agent: string | null;
  }>(
    token
      ? "select user_id, expires_at, ip_address, user_agent from sessions where token = $1"
      : "select user_id, expires_at, ip_address, user_agent from sessions",
    token ? [token] : [],
  );
  return rows;
}

function depsFor(auth: Auth, cookie: string | null): AccessDeps {
  return {
    sessionUser: async () => {
      const result = await auth.api.getSession({
        headers: new Headers(cookie ? { cookie } : {}),
      });
      return result
        ? { id: result.user.id, email: result.user.email, name: result.user.name ?? null }
        : null;
    },
    memberships: (userId) => membershipsForUser(app.pool, userId),
  };
}

async function signIn(
  call: ReturnType<typeof caller>,
  who: DemoAccountKey,
  ip = freshIp(),
): Promise<string> {
  const response = await call("POST", "/sign-in/demo", { body: { account: who }, ip });
  expect(response.status).toBe(200);
  const cookie = sessionCookie(response);
  expect(cookie).not.toBeNull();
  return cookie!;
}

beforeAll(async () => {
  admin = adminDb();
  app = appDb(6);
  await seedDemoTenants(admin, "2026-05-12");
  await admin.pool.query("delete from auth_rate_limits");
  await admin.pool.query("delete from sessions");
  await admin.pool.query("delete from verifications");
  juniperId = (await tenantPublicBySlug(app.pool, "juniper-row"))!.id;
  stonecropId = (await tenantPublicBySlug(app.pool, "stonecrop"))!.id;
}, 180_000);

afterAll(async () => {
  await app.end();
  await admin.end();
});

describe("configuration", () => {
  it("keeps telemetry off in the options themselves", () => {
    const options = authOptions({
      pool: app.pool,
      appUrl: "http://localhost:3200",
      secret: TEST_SECRET,
      demoMode: true,
      magicLink: null,
    });
    expect(options.telemetry).toEqual({ enabled: false });
    expect(options.secret).toBe(TEST_SECRET);
    expect(options.baseURL).toBe("http://localhost:3200");
    expect(options.session.cookieCache).toEqual({ enabled: false });
    expect(options.rateLimit).toMatchObject({ enabled: true, storage: "database" });
    expect(JSON.stringify(options)).not.toMatch(/disableCSRFCheck|disableOriginCheck/);
  });

  it("refuses a short secret", () => {
    expect(() =>
      authOptions({
        pool: app.pool,
        appUrl: "http://localhost:3200",
        secret: "too-short",
        demoMode: true,
        magicLink: null,
      }),
    ).toThrow(/32/);
  });
});

describe("only the endpoints we use exist", () => {
  const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
  const ALLOWED = new Set([
    "GET /get-session",
    "POST /sign-out",
    "POST /sign-in/demo",
    "POST /sign-in/magic-link",
    "GET /magic-link/verify",
  ]);

  it("answers 404 for every other method and path the installed version registers", async () => {
    const { auth, features } = testAuth(app);
    const call = caller(auth, features);
    const paths = Object.values(auth.api)
      .map((e) => (e as { path?: string }).path)
      .filter((p): p is string => typeof p === "string")
      .map((p) => p.replace(/:[a-zA-Z]+/g, "x"));
    // The walk must see the real list, not an empty one.
    expect(paths.length).toBeGreaterThan(25);
    expect(paths).toEqual(expect.arrayContaining(["/sign-up/email", "/ok", "/list-sessions"]));
    const cookie = await signIn(call, "dana");
    let checked = 0;
    for (const path of new Set([...paths, "/", "/nope", "/sign-in", "/../sign-in/demo"])) {
      for (const method of METHODS) {
        if (ALLOWED.has(`${method} ${path}`)) continue;
        const response = await call(method, path, {
          cookie,
          body: method === "GET" ? undefined : { email: "a@example.com", password: "x".repeat(12) },
        });
        expect(response.status, `${method} ${path}`).toBe(404);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it("keeps a second fence for server calls that bypass the route", async () => {
    const { auth } = testAuth(app);
    await expect(
      auth.api.signUpEmail({
        body: { email: "new@example.com", password: "x".repeat(12), name: "N" },
      }),
    ).rejects.toMatchObject({ status: "NOT_FOUND" });
    const { rows } = await admin.pool.query("select 1 from users where email = 'new@example.com'");
    expect(rows).toHaveLength(0);
  });

  it("has no demo endpoint when DEMO_MODE is off and no magic link without Resend", async () => {
    const { auth, features } = testAuth(app, { demoMode: false, magicLink: null });
    const call = caller(auth, features);
    expect((await call("POST", "/sign-in/demo", { body: { account: "dana" } })).status).toBe(404);
    expect(
      (await call("POST", "/sign-in/magic-link", { body: { email: OWNER_INBOX } })).status,
    ).toBe(404);
    expect((await call("GET", "/magic-link/verify?token=x")).status).toBe(404);
    // Not registered at all, so even a server call can't reach it.
    expect("signInDemo" in auth.api).toBe(false);
    expect((await call("GET", "/get-session")).status).toBe(200);
  });
});

describe("demo sign-in", () => {
  it("signs in only the three fixed accounts, by key", async () => {
    const { auth, features } = testAuth(app);
    const call = caller(auth, features);
    for (const body of [
      { account: "someone" },
      { account: "dana", email: "owner@example.com" },
      { email: "owner@example.com" },
      { userId: DEMO_ACCOUNTS.dana.userId },
      {},
    ]) {
      const response = await call("POST", "/sign-in/demo", { body });
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(sessionCookie(response)).toBeNull();
    }
    for (const key of ["dana", "marisol", "hannah"] as const) {
      const cookie = await signIn(call, key);
      const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
      expect(session?.user.id).toBe(DEMO_ACCOUNTS[key].userId);
    }
  });

  it("refuses when the seeded user's email doesn't match", async () => {
    const { auth, features } = testAuth(app);
    const call = caller(auth, features);
    const id = DEMO_ACCOUNTS.hannah.userId;
    await admin.pool.query("update users set email = 'moved@example.com' where id = $1", [id]);
    try {
      const response = await call("POST", "/sign-in/demo", { body: { account: "hannah" } });
      expect(response.status).toBe(401);
      expect(sessionCookie(response)).toBeNull();
    } finally {
      await admin.pool.query("update users set email = $2 where id = $1", [
        id,
        DEMO_ACCOUNTS.hannah.email,
      ]);
    }
  });
});

describe("sessions and cookies", () => {
  it("stores the session in Postgres for 8 hours with no IP address or browser string", async () => {
    const { auth, features } = testAuth(app);
    const call = caller(auth, features);
    const response = await call("POST", "/sign-in/demo", {
      body: { account: "dana" },
      headers: { "user-agent": "Mozilla/5.0 test-browser" },
    });
    const cookie = sessionCookie(response)!;
    const [row] = await sessionRows(tokenOf(cookie));
    expect(row).toBeDefined();
    expect(row!.user_id).toBe(DEMO_ACCOUNTS.dana.userId);
    expect(row!.ip_address).toBeNull();
    expect(row!.user_agent).toBeNull();
    const hours = (row!.expires_at.getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(SESSION_HOURS - 0.1);
    expect(hours).toBeLessThanOrEqual(SESSION_HOURS);
  });

  it("refuses a session row with an IP address or browser string at the database", async () => {
    const [row] = await sessionRows();
    await expect(
      app.pool.query(
        `insert into sessions (id, user_id, token, expires_at, ip_address)
         values (gen_random_uuid(), $1, 'tracking-test', now() + interval '1 hour', '203.0.113.9')`,
        [row!.user_id],
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("sets an HttpOnly, SameSite=Lax cookie on path / (not Secure on http://localhost)", async () => {
    const { auth, features } = testAuth(app);
    const header = setCookieHeader(
      await caller(auth, features)("POST", "/sign-in/demo", { body: { account: "dana" } }),
    );
    expect(header).toMatch(/^slatehour\.session_token=/);
    expect(header).toMatch(/; HttpOnly/);
    expect(header).toMatch(/; SameSite=Lax/);
    expect(header).toMatch(/; Path=\//);
    expect(header).not.toMatch(/Secure/);
  });

  it("adds Secure and the __Secure- prefix on an https app URL", async () => {
    const origin = "https://slatehour.example";
    const { auth } = testAuth(app, { appUrl: origin });
    const response = await auth.handler(
      new Request(`${origin}/api/auth/sign-in/demo`, {
        method: "POST",
        headers: { origin, "content-type": "application/json", "x-slatehour-client-ip": freshIp() },
        body: JSON.stringify({ account: "dana" }),
      }),
    );
    expect(response.status).toBe(200);
    const header = setCookieHeader(response);
    expect(header).toMatch(/^__Secure-slatehour\.session_token=/);
    expect(header).toMatch(/; Secure/);
    expect(header).toMatch(/; HttpOnly/);
  });

  it("signing out deletes the row and the old cookie stops working", async () => {
    const { auth, features } = testAuth(app);
    const call = caller(auth, features);
    const cookie = await signIn(call, "marisol");
    const token = tokenOf(cookie);
    expect(await sessionRows(token)).toHaveLength(1);
    const out = await call("POST", "/sign-out", { cookie, body: {} });
    expect(out.status).toBe(200);
    expect(await sessionRows(token)).toHaveLength(0);
    // Resend the old cookie: no session, through the route and on the server.
    const again = await call("GET", "/get-session", { cookie });
    expect(await again.json()).toBeNull();
    await expect(checkAccess(depsFor(auth, cookie), juniperId, "staff")).rejects.toMatchObject({
      code: "SIGNED_OUT",
    });
  });

  it("refuses an expired session", async () => {
    const { auth, features } = testAuth(app);
    const cookie = await signIn(caller(auth, features), "dana");
    await admin.pool.query(
      "update sessions set expires_at = now() - interval '1 minute' where token = $1",
      [tokenOf(cookie)],
    );
    expect(await auth.api.getSession({ headers: new Headers({ cookie }) })).toBeNull();
    await expect(checkAccess(depsFor(auth, cookie), juniperId, "staff")).rejects.toMatchObject({
      code: "SIGNED_OUT",
    });
  });

  it("refuses a tampered cookie, a forged signature and a bare token", async () => {
    const { auth, features } = testAuth(app);
    const cookie = await signIn(caller(auth, features), "dana");
    const [name, value] = [cookie.split("=")[0]!, decodeURIComponent(cookie.split("=")[1]!)];
    const [token, signature] = value.split(".");
    const flipped = signature!.slice(0, -2) + (signature!.endsWith("AA") ? "BB" : "AA");
    // A different last character: "x" alone would leave a token that already ends in x untouched.
    const lastSwapped = token!.endsWith("x") ? "y" : "x";
    const wrongKey = createHmac("sha256", "another-secret-another-secret-0123")
      .update(token!)
      .digest("base64");
    for (const bad of [
      `${name}=${encodeURIComponent(`${token}.${flipped}`)}`,
      `${name}=${encodeURIComponent(`${token}.${wrongKey}`)}`,
      `${name}=${token}`,
      `${name}=${encodeURIComponent(`${token!.slice(0, -1)}${lastSwapped}.${signature}`)}`,
    ]) {
      expect(await auth.api.getSession({ headers: new Headers({ cookie: bad }) })).toBeNull();
    }
  });
});

describe("requireRole", () => {
  it("lets each owner into their own business only (404 for the other)", async () => {
    const { auth, features } = testAuth(app);
    const call = caller(auth, features);
    const dana = depsFor(auth, await signIn(call, "dana"));
    const hannah = depsFor(auth, await signIn(call, "hannah"));
    expect(await checkAccess(dana, juniperId, "owner")).toMatchObject({
      tenantSlug: "juniper-row",
      role: "owner",
    });
    expect(await checkAccess(hannah, stonecropId, "owner")).toMatchObject({
      tenantSlug: "stonecrop",
    });
    for (const [deps, other] of [
      [dana, stonecropId],
      [hannah, juniperId],
    ] as const) {
      for (const role of ["owner", "staff"] as const) {
        await expect(checkAccess(deps, other, role)).rejects.toMatchObject({ code: "NOT_FOUND" });
      }
    }
    // Not a UUID, an unknown UUID: also 404.
    await expect(checkAccess(dana, "juniper-row", "staff")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      checkAccess(dana, "00000000-0000-4000-8000-000000000000", "staff"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("through withTenant: the other business gives 404 and no rows", async () => {
    const { auth, features } = testAuth(app);
    const call = caller(auth, features);
    const runInTenant = <T>(tenantId: string, fn: (tx: Tx) => Promise<T>) =>
      app.withTenant(tenantId, fn);
    const countBookings = (tx: Tx) =>
      tx
        .select({ n: sql<number>`count(*)::int` })
        .from(bookings)
        .then((r) => r[0]!.n);

    for (const [who, own, other] of [
      ["dana", juniperId, stonecropId],
      ["hannah", stonecropId, juniperId],
    ] as const) {
      const deps = depsFor(auth, await signIn(call, who));
      let ran = false;
      await expect(
        withAccessUsing(deps, runInTenant, other, "staff", async (tx) => {
          ran = true;
          return countBookings(tx);
        }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(ran).toBe(false);
      // Their own business works and sees only its own rows.
      const ownRows = await withAccessUsing(deps, runInTenant, own, "staff", (tx) =>
        tx.select({ tenantId: bookings.tenantId }).from(bookings),
      );
      expect(ownRows.length).toBeGreaterThan(0);
      expect(new Set(ownRows.map((r) => r.tenantId))).toEqual(new Set([own]));
      // And the other business's bookings, asked for by ID, are not there.
      const otherIds = await admin.withTenant(other, (tx) =>
        tx.select({ id: bookings.id }).from(bookings).where(eq(bookings.tenantId, other)).limit(5),
      );
      const leaked = await withAccessUsing(deps, runInTenant, own, "staff", (tx) =>
        tx
          .select({ id: bookings.id })
          .from(bookings)
          .where(sql`${bookings.id} in ${otherIds.map((r) => r.id)}`),
      );
      expect(leaked).toEqual([]);
    }
  });

  it("refuses a staff member an owner action", async () => {
    const { auth, features } = testAuth(app);
    const marisol = depsFor(auth, await signIn(caller(auth, features), "marisol"));
    expect(await checkAccess(marisol, juniperId, "staff")).toMatchObject({ role: "staff" });
    await expect(checkAccess(marisol, juniperId, "owner")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("refuses at once when the membership is removed mid-session", async () => {
    const { auth, features } = testAuth(app);
    const cookie = await signIn(caller(auth, features), "marisol");
    const deps = depsFor(auth, cookie);
    expect(await checkAccess(deps, juniperId, "staff")).toBeTruthy();
    const removed = await admin.withTenant(juniperId, (tx) =>
      tx
        .delete(memberships)
        .where(eq(memberships.userId, DEMO_ACCOUNTS.marisol.userId))
        .returning(),
    );
    try {
      expect(removed).toHaveLength(1);
      await expect(checkAccess(deps, juniperId, "staff")).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      // The session itself is still valid; only the membership decides.
      expect(await auth.api.getSession({ headers: new Headers({ cookie }) })).not.toBeNull();
    } finally {
      await admin.withTenant(juniperId, (tx) => tx.insert(memberships).values(removed));
    }
    expect(await checkAccess(deps, juniperId, "staff")).toBeTruthy();
  });

  it("fails closed when a lookup errors", async () => {
    const { auth, features } = testAuth(app);
    const deps = depsFor(auth, await signIn(caller(auth, features), "dana"));
    await expect(
      checkAccess(
        { ...deps, memberships: () => Promise.reject(new Error("db down")) },
        juniperId,
        "staff",
      ),
    ).rejects.toThrow("db down");
    await expect(
      checkAccess(
        { ...deps, sessionUser: () => Promise.reject(new Error("db down")) },
        juniperId,
        "staff",
      ),
    ).rejects.toThrow("db down");
    await expect(checkAccess(depsFor(auth, null), juniperId, "staff")).rejects.toBeInstanceOf(
      AccessError,
    );
  });
});

describe("cross-site requests", () => {
  it("refuses sign-in and sign-out from another origin or with no origin", async () => {
    const { auth, features } = testAuth(app);
    const call = caller(auth, features);
    const cookie = await signIn(call, "dana");
    for (const origin of ["https://evil.example", "http://localhost:3201", "null", null]) {
      const signInResponse = await call("POST", "/sign-in/demo", {
        body: { account: "dana" },
        origin,
      });
      expect(signInResponse.status, `sign-in from ${origin}`).toBe(403);
      expect(sessionCookie(signInResponse)).toBeNull();
      const signOutResponse = await call("POST", "/sign-out", { cookie, body: {}, origin });
      expect(signOutResponse.status, `sign-out from ${origin}`).toBe(403);
    }
    expect(await sessionRows(tokenOf(cookie))).toHaveLength(1);
  });

  it("is refused by Better Auth's own checks too, without our route in front", () => {
    // Better Auth skips its origin check under tests, so this runs in a child process that looks
    // like production (fixtures/origin-check.ts).
    const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: "production" };
    delete env.TEST;
    delete env.VITEST;
    const out = execFileSync(
      process.execPath,
      ["--import", "./scripts/ts-hooks.mjs", "tests/integration/fixtures/origin-check.ts"],
      { cwd: process.cwd(), env, encoding: "utf8", timeout: 60_000 },
    );
    expect(JSON.parse(out.trim().split("\n").at(-1)!)).toEqual({
      sameSiteSignIn: 200,
      foreignSignIn: 403,
      foreignSignOut: 403,
      stillSignedIn: true,
      sameSiteSignOut: 200,
    });
  });
});

describe("rate limits", () => {
  it("are stored in Postgres and stop the 11th demo sign-in in a minute from one address", async () => {
    const { auth, features } = testAuth(app);
    const call = caller(auth, features);
    const ip = freshIp();
    for (let i = 0; i < 10; i += 1) {
      expect((await call("POST", "/sign-in/demo", { body: { account: "dana" }, ip })).status).toBe(
        200,
      );
    }
    const limited = await call("POST", "/sign-in/demo", { body: { account: "dana" }, ip });
    expect(limited.status).toBe(429);
    expect(sessionCookie(limited)).toBeNull();
    // Another address still gets in.
    expect((await call("POST", "/sign-in/demo", { body: { account: "dana" } })).status).toBe(200);
    const { rows } = await admin.pool.query<{ key: string }>(
      "select key from auth_rate_limits where key like $1",
      [`%${ip}%`],
    );
    expect(rows.length).toBeGreaterThan(0);
  });

  it("allows three magic-link requests per address in ten minutes", async () => {
    const { auth, features } = testAuth(app);
    const call = caller(auth, features);
    const ip = freshIp();
    for (let i = 0; i < 3; i += 1) {
      const r = await call("POST", "/sign-in/magic-link", { body: { email: "x@example.com" }, ip });
      expect(r.status).toBe(200);
    }
    expect(
      (await call("POST", "/sign-in/magic-link", { body: { email: "x@example.com" }, ip })).status,
    ).toBe(429);
  });

  it("on Vercel counts x-vercel-forwarded-for: a made-up x-forwarded-for or our own header gets no fresh allowance", async () => {
    const { auth, features } = testAuth(app);
    const call = caller(auth, features);
    const real = freshIp();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      const response = await call("POST", "/sign-in/demo", {
        body: { account: "dana" },
        ip: `198.51.100.${i + 1}`, // spoofed x-forwarded-for, different every time
        ipSource: "vercel",
        headers: { "x-vercel-forwarded-for": real, "x-slatehour-client-ip": `192.0.2.${i + 1}` },
      });
      statuses.push(response.status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
  });

  it("with no trusted source, every client shares one strict bucket whatever it sends", async () => {
    await admin.pool.query("delete from auth_rate_limits");
    const { auth, features } = testAuth(app);
    const call = caller(auth, features);
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      const response = await call("POST", "/sign-in/demo", {
        body: { account: "dana" },
        ip: freshIp(),
        ipSource: "none",
        headers: { "x-slatehour-client-ip": freshIp() },
      });
      statuses.push(response.status);
    }
    expect(statuses.at(-1)).toBe(429);
    await admin.pool.query("delete from auth_rate_limits");
  });
});

describe("magic links", () => {
  const ownerUserId = "5e1a7c00-0000-4000-8000-0000000f1a11";

  beforeAll(async () => {
    await admin.pool.query(
      `insert into users (id, email, name, email_verified) values ($1, $2, 'Owner inbox', true)
       on conflict (id) do nothing`,
      [ownerUserId, OWNER_INBOX],
    );
  });
  afterAll(async () => {
    await admin.pool.query("delete from users where id = $1", [ownerUserId]);
  });

  const request = (call: ReturnType<typeof caller>, email: string, callbackURL?: string) =>
    call("POST", "/sign-in/magic-link", { body: { email, callbackURL } });

  it("sends only to OWNER_INBOX and answers every address the same way", async () => {
    const { auth, features, sent } = testAuth(app);
    const call = caller(auth, features);
    const answers: { status: number; body: string; ms: number }[] = [];
    for (const email of [
      OWNER_INBOX, // known and allowed
      OWNER_INBOX.toUpperCase(), // same inbox, other case
      "owner@example.com", // known user, refused recipient
      "nobody-here@example.com", // unknown
      "not an email",
    ]) {
      const start = performance.now();
      const response = await request(call, email);
      answers.push({
        status: response.status,
        body: await response.text(),
        ms: performance.now() - start,
      });
    }
    expect(sent.map((m) => m.to.toLowerCase())).toEqual([OWNER_INBOX, OWNER_INBOX]);
    // Same status and body for known, unknown, refused and even malformed addresses (a malformed
    // one is swapped for the sink address before validation, like any refused one).
    const [a, ...rest] = answers;
    expect(a!.status).toBe(200);
    for (const x of rest) {
      expect(x.status).toBe(a!.status);
      expect(x.body).toBe(a!.body);
    }
    // No visitor address is stored: refused ones become a sink address.
    const { rows } = await admin.pool.query<{ value: string }>("select value from verifications");
    const values = rows.map((r) => r.value).join("\n");
    expect(values).not.toMatch(/nobody-here|owner@example\.com/);
    expect(values).toMatch(new RegExp(REFUSED_ADDRESS.replace(/\./g, "\\.")));
  });

  it("takes about the same time for an allowed and a refused address", async () => {
    const { auth, features } = testAuth(app, {
      magicLink: {
        ownerInbox: OWNER_INBOX,
        // A slow sender: the request must not wait for it.
        send: () => new Promise((resolve) => setTimeout(resolve, 400)),
        schedule: (task) => void task(),
      },
    });
    const call = caller(auth, features);
    const time = async (email: string) => {
      const start = performance.now();
      await request(call, email);
      return performance.now() - start;
    };
    const median = (xs: number[]) => xs.sort((p, q) => p - q)[Math.floor(xs.length / 2)]!;
    const allowed: number[] = [];
    const refused: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      allowed.push(await time(OWNER_INBOX));
      refused.push(await time("someone-else@example.com"));
    }
    expect(median(allowed)).toBeLessThan(300);
    expect(Math.abs(median(allowed) - median(refused))).toBeLessThan(100);
  });

  it("signs in once with a hashed token that expires in 10 minutes, then refuses the link", async () => {
    const { auth, features, sent } = testAuth(app);
    const call = caller(auth, features);
    await admin.pool.query("delete from verifications");
    await request(call, OWNER_INBOX, "/dashboard");
    const url = new URL(sent.at(-1)!.url);
    const token = url.searchParams.get("token")!;
    expect(token.length).toBeGreaterThan(20);
    const { rows } = await admin.pool.query<{
      identifier: string;
      value: string;
      expires_at: Date;
    }>("select identifier, value, expires_at from verifications");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.identifier).not.toContain(token);
    expect(rows[0]!.value).not.toContain(token);
    const minutes = (rows[0]!.expires_at.getTime() - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(9.5);
    expect(minutes).toBeLessThanOrEqual(10);

    const path = `${url.pathname.replace("/api/auth", "")}${url.search}`;
    const first = await call("GET", path);
    expect(first.status).toBe(302);
    expect(first.headers.get("location")).toBe(`${APP_ORIGIN}/dashboard`);
    const cookie = sessionCookie(first)!;
    const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
    expect(session?.user.id).toBe(ownerUserId);

    const second = await call("GET", path);
    expect(second.status).toBe(302);
    expect(second.headers.get("location")).toMatch(
      new RegExp(`^${APP_ORIGIN}/signin\\?next=%2Fdashboard&error=`),
    );
    expect(sessionCookie(second)).toBeNull();
  });

  it("refuses an expired link", async () => {
    const { auth, features, sent } = testAuth(app);
    const call = caller(auth, features);
    await request(call, OWNER_INBOX);
    const url = new URL(sent.at(-1)!.url);
    await admin.pool.query("update verifications set expires_at = now() - interval '1 second'");
    const response = await call("GET", `${url.pathname.replace("/api/auth", "")}${url.search}`);
    expect(response.headers.get("location")).toMatch(
      new RegExp(`^${APP_ORIGIN}/signin\\?next=%2Fdashboard&error=`),
    );
    expect(sessionCookie(response)).toBeNull();
  });

  it("never signs up a new user", async () => {
    await admin.pool.query("update users set email = 'parked@example.com' where id = $1", [
      ownerUserId,
    ]);
    try {
      const { auth, features, sent } = testAuth(app);
      const call = caller(auth, features);
      await request(call, OWNER_INBOX);
      const url = new URL(sent.at(-1)!.url);
      const response = await call("GET", `${url.pathname.replace("/api/auth", "")}${url.search}`);
      expect(response.headers.get("location")).toMatch(
        new RegExp(`^${APP_ORIGIN}/signin\\?next=%2Fdashboard&error=`),
      );
      const { rows } = await admin.pool.query("select 1 from users where lower(email) = $1", [
        OWNER_INBOX,
      ]);
      expect(rows).toHaveLength(0);
    } finally {
      await admin.pool.query("update users set email = $2 where id = $1", [
        ownerUserId,
        OWNER_INBOX,
      ]);
    }
  });

  it("keeps the after-sign-in path on this site", async () => {
    for (const evil of [
      "//evil.example",
      "/\\evil.example",
      "https://evil.example/dashboard",
      "%2F%2Fevil.example",
      "javascript:alert(1)",
    ]) {
      const { auth, features, sent } = testAuth(app);
      const call = caller(auth, features);
      await request(call, OWNER_INBOX, evil);
      const url = new URL(sent.at(-1)!.url);
      const response = await call("GET", `${url.pathname.replace("/api/auth", "")}${url.search}`);
      expect(response.headers.get("location"), evil).toBe(`${APP_ORIGIN}/dashboard`);
    }
  });

  it("never logs a link or a token, and writes nothing to the outbox", async () => {
    const outboxBefore = await admin.pool.query("select count(*)::int as n from email_log");
    const lines: string[] = [];
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        lines.push(args.map(String).join(" "));
      }),
    );
    try {
      const { auth, features, sent } = testAuth(app, {
        magicLink: {
          ownerInbox: OWNER_INBOX,
          send: async (m) => {
            sent.push(m);
            throw new Error(`Resend failed for ${m.url}`);
          },
          schedule: (task) => void task(),
        },
      });
      const call = caller(auth, features);
      await request(call, OWNER_INBOX);
      await new Promise((resolve) => setTimeout(resolve, 50));
      const url = sent.at(-1)!.url;
      const token = new URL(url).searchParams.get("token")!;
      await call("GET", `/magic-link/verify?token=${token}`);
      const text = lines.join("\n");
      expect(text).not.toContain(token);
      expect(text).not.toContain("magic-link/verify");
      expect(text).toContain("Magic link not sent (Error).");
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    const outboxAfter = await admin.pool.query("select count(*)::int as n from email_log");
    expect(outboxAfter.rows[0].n).toBe(outboxBefore.rows[0].n);
  });
});
