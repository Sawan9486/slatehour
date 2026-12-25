// @vitest-environment node
// The app's lazy connection: a failed first connection must not stick, an unsafe role must.
import type { Database } from "./client";

const created: { ended: boolean }[] = [];
let checks: (() => Promise<void>)[] = [];

vi.mock("@/env", () => ({
  env: { DATABASE_URL: "postgres://fake_role:fake_password@db.invalid/fake" },
}));
vi.mock("./client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./client")>()),
  createDatabase: (): Database => {
    const state = { ended: false };
    created.push(state);
    return {
      pool: {} as Database["pool"],
      withTenant: async (_id, fn) => fn({} as never),
      end: async () => {
        state.ended = true;
      },
    };
  },
}));
vi.mock("./role-guard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./role-guard")>()),
  assertSafeAppRole: () => checks.shift()!(),
}));

const tenant = "00000000-0000-4000-8000-000000000000";

beforeEach(() => {
  vi.resetModules();
  created.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("the app database", () => {
  it("tries again on the next request after the first connection failed", async () => {
    const down = Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
    checks = [() => Promise.reject(down), () => Promise.resolve()];
    const { withTenant } = await import("./index");
    await expect(withTenant(tenant, async () => "rows")).rejects.toThrow(/ECONNREFUSED/);
    await expect(withTenant(tenant, async () => "rows")).resolves.toBe("rows");
    expect(created).toHaveLength(2);
    expect(created[0]!.ended).toBe(true); // the failed pool was closed
    expect(created[1]!.ended).toBe(false);
  });

  it("parallel first requests share one attempt", async () => {
    let release!: () => void;
    checks = [() => new Promise<void>((r) => (release = r))];
    const { withTenant } = await import("./index");
    const calls = Array.from({ length: 5 }, () => withTenant(tenant, async () => 1));
    release();
    expect(await Promise.all(calls)).toEqual([1, 1, 1, 1, 1]);
    expect(created).toHaveLength(1);
  });

  it("parallel requests during a failed attempt all fail, then the next one retries", async () => {
    let fail!: (e: Error) => void;
    checks = [() => new Promise<void>((_r, j) => (fail = j)), () => Promise.resolve()];
    const { withTenant } = await import("./index");
    const calls = Array.from({ length: 3 }, () => withTenant(tenant, async () => 1));
    fail(new Error("timeout"));
    expect((await Promise.allSettled(calls)).map((r) => r.status)).toEqual([
      "rejected",
      "rejected",
      "rejected",
    ]);
    await expect(withTenant(tenant, async () => 2)).resolves.toBe(2);
    expect(created).toHaveLength(2);
  });

  it("an unsafe role is remembered: every later call is refused without reconnecting", async () => {
    const { UnsafeDatabaseRoleError } = await import("./role-guard");
    checks = [() => Promise.reject(new UnsafeDatabaseRoleError(["is a superuser"]))];
    const { withTenant } = await import("./index");
    await expect(withTenant(tenant, async () => 1)).rejects.toThrow(/Refusing to serve/);
    await expect(withTenant(tenant, async () => 1)).rejects.toThrow(/Refusing to serve/);
    expect(created).toHaveLength(1);
  });
});
