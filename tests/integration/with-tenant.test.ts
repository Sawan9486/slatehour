// withTenant under pool pressure: reused connections, errors and rollbacks, parallel calls, and a
// transaction handle used after its callback has ended.
import { eq, sql } from "drizzle-orm";
import { createDatabase, isClosedTransactionError, type Database, type Tx } from "@/lib/db/client";
import { assertSafeAppRole, UnsafeDatabaseRoleError } from "@/lib/db/role-guard";
import { bookings, clients } from "@/lib/db/schema";
import { testDatabaseUrls } from "../test-database";
import { adminDb, codeOf, createMiniTenant, type MiniTenant } from "./helpers";

let admin: Database;
let a: MiniTenant;
let b: MiniTenant;

beforeAll(async () => {
  admin = adminDb();
  a = await createMiniTenant(admin, "wt-alpha");
  b = await createMiniTenant(admin, "wt-bravo");
});
afterAll(async () => {
  await admin.end();
});

const tenantSetting = (tx: Tx) =>
  tx
    .execute<{ t: string | null }>(sql`select current_setting('app.tenant_id', true) as t`)
    .then((r) => r.rows[0]!.t);
const bookingTenants = (tx: Tx) =>
  tx
    .selectDistinct({ t: bookings.tenantId })
    .from(bookings)
    .then((rows) => rows.map((r) => r.t));

/** What a bare query on the pool sees: no tenant, so nothing. */
async function leftover(db: Database) {
  const { rows } = await db.pool.query<{ t: string | null; n: number }>(
    "select current_setting('app.tenant_id', true) as t, (select count(*)::int from bookings) as n",
  );
  return rows[0]!;
}

describe("a pool of one connection", () => {
  let one: Database;
  beforeEach(() => {
    one = createDatabase(testDatabaseUrls().appUrl, { max: 1 });
  });
  afterEach(async () => {
    await one.end();
  });

  it("alternating tenants on the same connection, each sees only its own rows", async () => {
    for (const t of [a, b, a, b, a]) {
      const seen = await one.withTenant(t.id, async (tx) => ({
        setting: await tenantSetting(tx),
        tenants: await bookingTenants(tx),
        pid: (await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`)).rows[0]!.pid,
      }));
      expect(seen.setting).toBe(t.id);
      expect(seen.tenants).toEqual([t.id]);
      expect(one.pool.totalCount).toBe(1);
      // The setting ended with the transaction: the same connection now sees nothing.
      expect(await leftover(one)).toEqual({ t: "", n: 0 });
    }
  });

  it("after a thrown error the transaction is rolled back and the next tenant is clean", async () => {
    await expect(
      one.withTenant(a.id, async (tx) => {
        await tx.update(clients).set({ firstName: "Rolled" }).where(eq(clients.id, a.clientIds[0]));
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await leftover(one)).toEqual({ t: "", n: 0 });
    const [c] = await one.withTenant(a.id, (tx) =>
      tx.select().from(clients).where(eq(clients.id, a.clientIds[0])),
    );
    expect(c!.firstName).toBe("One");
    expect(await one.withTenant(b.id, bookingTenants)).toEqual([b.id]);
  });

  it("after a database error (aborted transaction) the connection is reusable", async () => {
    const code = await codeOf(
      one.withTenant(a.id, async (tx) => {
        await tx.execute(sql`select 1 / 0`);
      }),
    );
    expect(code).toBe("22012");
    expect(await one.withTenant(b.id, tenantSetting)).toBe(b.id);
    expect(await leftover(one)).toEqual({ t: "", n: 0 });
  });

  it("a handle kept from tenant A can't run inside tenant B's transaction", async () => {
    let kept: Tx | undefined;
    await one.withTenant(a.id, async (tx) => {
      kept = tx;
    });
    const sneaked = await one.withTenant(b.id, async () => {
      // B holds the only connection right now. A's handle must not reach it.
      return kept!
        .select()
        .from(bookings)
        .then(
          (rows) => `ran and saw ${rows.length} rows`,
          (e: unknown) => (isClosedTransactionError(e) ? "closed" : String(e)),
        );
    });
    expect(sneaked).toBe("closed");
    await expect(kept!.select().from(bookings)).rejects.toSatisfy(isClosedTransactionError);
  });
});

describe("a session-level tenant setting made inside the callback", () => {
  // set_config(..., false) or a raw commit would leave the connection carrying tenant X after
  // release. withTenant clears the setting before the connection goes back to the pool.
  let one: Database;
  beforeAll(() => {
    one = createDatabase(testDatabaseUrls().appUrl, { max: 1 });
  });
  afterAll(async () => {
    await one.end();
  });

  const expectClean = async () => {
    const r = await leftover(one);
    expect([null, ""]).toContain(r.t);
    expect(r.n).toBe(0);
  };

  it("set_config(..., false) doesn't outlive the call", async () => {
    await one.withTenant(a.id, (tx) =>
      tx.execute(sql`select set_config('app.tenant_id', ${b.id}, false)`),
    );
    await expectClean();
  });

  it("nor after a raw commit inside the callback", async () => {
    await one.withTenant(a.id, async (tx) => {
      await tx.execute(sql`commit`);
      await tx.execute(sql`select set_config('app.tenant_id', ${b.id}, false)`);
    });
    await expectClean();
  });

  it("nor when the callback then fails", async () => {
    await expect(
      one.withTenant(a.id, async (tx) => {
        await tx.execute(sql`commit`);
        await tx.execute(sql`select set_config('app.tenant_id', ${b.id}, false)`);
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    await expectClean();
  });

  it("a connection whose setting can't be cleared is destroyed, not reused", async () => {
    const pids = new Set<number>();
    const pid = async () =>
      (await one.pool.query<{ p: number }>("select pg_backend_pid() as p")).rows[0]!.p;
    pids.add(await pid());
    // Ending the connection's own backend makes the clear fail (the session is gone).
    await expect(
      one.withTenant(a.id, async (tx) => {
        await tx.execute(sql`select pg_terminate_backend(pg_backend_pid())`).catch(() => undefined);
      }),
    ).rejects.toThrow();
    pids.add(await pid());
    expect(pids.size).toBe(2);
    await expectClean();
  });
});

describe("a transaction handle after its callback", () => {
  let db: Database;
  beforeAll(() => {
    db = createDatabase(testDatabaseUrls().appUrl, { max: 2 });
  });
  afterAll(async () => {
    await db.end();
  });

  it("throws when used after withTenant returned", async () => {
    let kept: Tx | undefined;
    await db.withTenant(a.id, async (tx) => {
      kept = tx;
      await tx.select().from(bookings);
    });
    await expect(kept!.select().from(bookings)).rejects.toSatisfy(isClosedTransactionError);
    await expect(kept!.execute(sql`select 1`)).rejects.toSatisfy(isClosedTransactionError);
  });

  it("throws for a query built inside but run after (an un-awaited query)", async () => {
    let pending: PromiseLike<unknown> | undefined;
    await db.withTenant(a.id, async (tx) => {
      pending = tx.update(clients).set({ firstName: "Late" }).where(eq(clients.id, a.clientIds[1]));
    });
    await expect(pending).rejects.toSatisfy(isClosedTransactionError);
    const [c] = await db.withTenant(a.id, (tx) =>
      tx.select().from(clients).where(eq(clients.id, a.clientIds[1])),
    );
    expect(c!.firstName).toBe("Two");
  });

  it("throws after the callback failed too", async () => {
    let kept: Tx | undefined;
    await expect(
      db.withTenant(a.id, async (tx) => {
        kept = tx;
        throw new Error("fail");
      }),
    ).rejects.toThrow("fail");
    await expect(kept!.select().from(bookings)).rejects.toSatisfy(isClosedTransactionError);
  });

  it("refuses a nested transaction, which would commit early", async () => {
    await expect(db.withTenant(a.id, (tx) => tx.transaction(async () => 1))).rejects.toThrow(
      "Nested transactions",
    );
  });
});

describe("many parallel calls on a small pool", () => {
  it("60 interleaved withTenant calls on 3 connections never see another tenant", async () => {
    const small = createDatabase(testDatabaseUrls().appUrl, { max: 3 });
    try {
      const jobs = Array.from({ length: 60 }, (_, i) => (i % 2 === 0 ? a : b));
      const results = await Promise.all(
        jobs.map((t, i) =>
          small
            .withTenant(t.id, async (tx) => {
              if (i % 3 === 0) await tx.execute(sql`select pg_sleep(0.005)`);
              const setting = await tenantSetting(tx);
              const seen = await bookingTenants(tx);
              if (i % 7 === 0) throw new Error(`planned failure ${i}`);
              return { expected: t.id, setting, seen };
            })
            .catch((e: Error) => ({ expected: t.id, failed: e.message })),
        ),
      );
      for (const r of results) {
        if ("failed" in r) {
          expect(r.failed).toMatch(/^planned failure/);
          continue;
        }
        expect(r.setting).toBe(r.expected);
        expect(r.seen).toEqual([r.expected]);
      }
      expect(small.pool.totalCount).toBeLessThanOrEqual(3);
      expect(await leftover(small)).toEqual({ t: "", n: 0 });
    } finally {
      await small.end();
    }
  });
});

describe("the app refuses an unsafe role", () => {
  it("accepts slatehour_app", async () => {
    const app = createDatabase(testDatabaseUrls().appUrl, { max: 1 });
    try {
      await expect(assertSafeAppRole(app.pool)).resolves.toBeUndefined();
    } finally {
      await app.end();
    }
  });

  it("refuses the owner role, which owns the tables", async () => {
    await expect(assertSafeAppRole(admin.pool)).rejects.toThrow(UnsafeDatabaseRoleError);
    await expect(assertSafeAppRole(admin.pool)).rejects.toThrow(/owns the tables/);
  });
});
