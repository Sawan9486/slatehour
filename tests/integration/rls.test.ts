// Row security in practice, as the app role: reads, writes across tenants, foreign keys, the
// tenants table, the lookup functions and the owner (forced row security).
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import { TenantIdError } from "@/lib/db/client";
import { membershipsForUser, tenantPublicBySlug } from "@/lib/db/lookup";
import { bookings, clients, emailLog, memberships, staff, tenants, users } from "@/lib/db/schema";
import { unusableTokenHash } from "@/lib/booking/tokens";
import {
  adminDb,
  appDb,
  codeOf,
  createMiniTenant,
  insertBooking,
  type MiniTenant,
} from "./helpers";

let admin: Database;
let app: Database;
let a: MiniTenant;
let b: MiniTenant;

beforeAll(async () => {
  admin = adminDb();
  app = appDb();
  a = await createMiniTenant(admin, "rls-juniper");
  b = await createMiniTenant(admin, "rls-stonecrop");
});
afterAll(async () => {
  await app.end();
  await admin.end();
});

const RLS = "42501"; // new row violates row-level security policy / permission denied
const FK = "23503";

describe("reading", () => {
  it("inside withTenant(A), select * from bookings returns only A's rows", async () => {
    const rows = await app.withTenant(a.id, (tx) => tx.select().from(bookings));
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map((r) => r.tenantId))).toEqual(new Set([a.id]));
    const raw = await app.withTenant(a.id, (tx) =>
      tx.execute<{ tenant_id: string }>(sql`select * from bookings`),
    );
    expect(raw.rows.every((r) => r.tenant_id === a.id)).toBe(true);
  });

  it.each(["clients", "staff", "services", "staff_services", "tenants"])(
    "%s shows only the current tenant",
    async (table) => {
      const col = table === "tenants" ? "id" : "tenant_id";
      const r = await app.withTenant(b.id, (tx) =>
        tx.execute<{ t: string }>(sql.raw(`select distinct ${col}::text as t from ${table}`)),
      );
      expect(r.rows.map((x) => x.t)).toEqual([b.id]);
    },
  );

  it("with no tenant set, every tenant table returns zero rows", async () => {
    for (const table of ["bookings", "clients", "staff", "services", "tenants", "memberships"]) {
      const { rows } = await app.pool.query<{ n: number }>(
        `select count(*)::int as n from ${table}`,
      );
      expect({ table, n: rows[0]!.n }).toEqual({ table, n: 0 });
    }
  });

  it("with an empty tenant setting, zero rows (nullif, not an error)", async () => {
    const client = await app.pool.connect();
    try {
      await client.query("begin");
      await client.query("select set_config('app.tenant_id', '', true)");
      const { rows } = await client.query<{ n: number }>("select count(*)::int as n from bookings");
      expect(rows[0]!.n).toBe(0);
    } finally {
      await client.query("rollback");
      client.release();
    }
  });

  it("with a malformed tenant setting, the query fails instead of matching anything", async () => {
    const client = await app.pool.connect();
    try {
      await client.query("begin");
      await client.query("select set_config('app.tenant_id', 'not-a-uuid', true)");
      expect(await codeOf(client.query("select count(*) from bookings"))).toBe("22P02");
    } finally {
      await client.query("rollback");
      client.release();
    }
  });

  it("withTenant refuses a missing or malformed tenant ID before touching the database", async () => {
    for (const bad of ["", "not-a-uuid", `${a.id}'; --`, undefined as unknown as string]) {
      await expect(app.withTenant(bad, async () => 1)).rejects.toBeInstanceOf(TenantIdError);
    }
    expect(app.pool.totalCount).toBeLessThanOrEqual(4);
  });

  it("an unknown tenant ID sees nothing", async () => {
    const rows = await app.withTenant(randomUUID(), (tx) => tx.select().from(bookings));
    expect(rows).toEqual([]);
  });
});

describe("writing across tenants", () => {
  it("inserting a row with another tenant's ID fails", async () => {
    const code = await codeOf(
      app.withTenant(a.id, (tx) =>
        tx.insert(clients).values({
          tenantId: b.id,
          email: "sneaky@example.com",
          firstName: "S",
          lastName: "N",
        }),
      ),
    );
    expect(code).toBe(RLS);
  });

  it("updating another tenant's row changes nothing", async () => {
    const updated = await app.withTenant(a.id, (tx) =>
      tx
        .update(clients)
        .set({ firstName: "Changed" })
        .where(eq(clients.id, b.clientIds[0]))
        .returning(),
    );
    expect(updated).toEqual([]);
    const [still] = await admin.withTenant(b.id, (tx) =>
      tx.select().from(clients).where(eq(clients.id, b.clientIds[0])),
    );
    expect(still!.firstName).toBe("One");
  });

  it("deleting another tenant's row deletes nothing", async () => {
    const deleted = await app.withTenant(a.id, (tx) =>
      tx.delete(emailLog).where(eq(emailLog.tenantId, b.id)).returning(),
    );
    expect(deleted).toEqual([]);
  });

  it("moving a row to another tenant fails", async () => {
    const code = await codeOf(
      app.withTenant(a.id, (tx) =>
        tx.update(clients).set({ tenantId: b.id }).where(eq(clients.id, a.clientIds[1])),
      ),
    );
    expect(code).toBe(RLS);
  });

  it("another tenant's tenants row can be neither read nor updated", async () => {
    const res = await app.withTenant(a.id, (tx) =>
      tx.update(tenants).set({ name: "Hijacked" }).where(eq(tenants.id, b.id)).returning(),
    );
    expect(res).toEqual([]);
  });
});

describe("references between tenants (composite keys)", () => {
  let day = 10;
  // Each attempt on its own day, so the exclusion constraint never answers first.
  const book = (over: Partial<{ staffId: string; serviceId: string; clientId: string }>) =>
    app.withTenant(a.id, (tx) =>
      insertBooking(tx, {
        tenantId: a.id,
        staffId: over.staffId ?? a.staffIds[1],
        serviceId: over.serviceId ?? a.serviceIds.plain,
        clientId: over.clientId ?? a.clientIds[1],
        start: new Date(Date.UTC(2026, 6, day++, 15)),
      }),
    );

  it("a booking can point at its own tenant's staff, service and client", async () => {
    expect(await codeOf(book({}))).toBeUndefined();
  });

  it.each([
    ["staff", { staffId: "b-staff" }],
    ["service", { serviceId: "b-service" }],
    ["client", { clientId: "b-client" }],
  ])("a booking can't point at another tenant's %s", async (_label, which) => {
    const over = {
      ...("staffId" in which ? { staffId: b.staffIds[1] } : {}),
      ...("serviceId" in which ? { serviceId: b.serviceIds.plain } : {}),
      ...("clientId" in which ? { clientId: b.clientIds[1] } : {}),
    };
    expect(await codeOf(book(over))).toBe(FK);
  });

  it("the owner can't make that reference either", async () => {
    const code = await codeOf(
      admin.withTenant(a.id, (tx) =>
        insertBooking(tx, {
          tenantId: a.id,
          staffId: b.staffIds[0],
          serviceId: a.serviceIds.plain,
          clientId: a.clientIds[0],
          start: new Date("2026-06-11T15:00:00Z"),
        }),
      ),
    );
    expect(code).toBe(FK);
  });

  it("a membership can't point at another tenant's staff", async () => {
    const userId = randomUUID();
    await admin.pool.query("insert into users (id, email) values ($1, $2)", [
      userId,
      `${userId}@example.com`,
    ]);
    const code = await codeOf(
      admin.withTenant(a.id, (tx) =>
        tx.insert(memberships).values({
          tenantId: a.id,
          userId,
          role: "staff",
          staffId: b.staffIds[0],
        }),
      ),
    );
    expect(code).toBe(FK);
  });
});

describe("the owner is filtered too (forced row security)", () => {
  it("sees nothing without a tenant", async () => {
    const { rows } = await admin.pool.query<{ n: number }>(
      "select (select count(*) from bookings) + (select count(*) from tenants) + (select count(*) from memberships) as n",
    );
    expect(Number(rows[0]!.n)).toBe(0);
  });

  it("sees only the tenant it set", async () => {
    const rows = await admin.withTenant(a.id, (tx) => tx.select().from(staff));
    expect(new Set(rows.map((r) => r.tenantId))).toEqual(new Set([a.id]));
  });
});

describe("email log and manage tokens", () => {
  it("each tenant sees only its own emails", async () => {
    for (const t of [a, b]) {
      await admin.withTenant(t.id, (tx) =>
        tx.insert(emailLog).values({
          tenantId: t.id,
          bookingId: t.bookingId,
          kind: "confirmed",
          fromName: "Test",
          toEmail: `one@${t.slug}.example.com`,
          toName: "One Client",
          subject: `Confirmed at ${t.slug}`,
          html: "<p>hi</p>",
          textBody: "hi",
        }),
      );
    }
    const seen = await app.withTenant(a.id, (tx) => tx.select().from(emailLog));
    expect(seen.map((e) => e.subject)).toEqual(["Confirmed at rls-juniper"]);
  });

  it("A's manage token finds nothing under B's tenant", async () => {
    const byHash = (tenantId: string) =>
      app.withTenant(tenantId, (tx) =>
        tx
          .select({ id: bookings.id })
          .from(bookings)
          .where(eq(bookings.manageTokenHash, a.tokenHash)),
      );
    expect(await byHash(a.id)).toEqual([{ id: a.bookingId }]);
    expect(await byHash(b.id)).toEqual([]);
  });

  it("a token hash is unique across all tenants", async () => {
    const code = await codeOf(
      admin.withTenant(b.id, (tx) =>
        insertBooking(tx, {
          tenantId: b.id,
          staffId: b.staffIds[1],
          serviceId: b.serviceIds.plain,
          clientId: b.clientIds[1],
          start: new Date("2026-06-12T15:00:00Z"),
          tokenHash: a.tokenHash,
        }),
      ),
    );
    expect(code).toBe("23505");
    expect(unusableTokenHash()).toHaveLength(32);
  });
});

describe("lookups before the tenant is known", () => {
  it("tenant_public_by_slug returns the public columns without a tenant set", async () => {
    const t = await tenantPublicBySlug(app.pool, "rls-juniper");
    expect(t).toMatchObject({ id: a.id, slug: "rls-juniper", name: "Tenant rls-juniper" });
    expect(Object.keys(t!).sort()).toEqual(
      [
        "accentHex",
        "address",
        "coverUrl",
        "email",
        "id",
        "intro",
        "logoUrl",
        "name",
        "phone",
        "slug",
        "timezone",
      ].sort(),
    );
    expect(await tenantPublicBySlug(app.pool, "no-such-tenant")).toBeNull();
  });

  it("memberships_for_user lists a user's tenants across tenants", async () => {
    const userId = randomUUID();
    await admin.pool.query("insert into users (id, email) values ($1, $2)", [
      userId,
      `multi-${userId}@example.com`,
    ]);
    for (const t of [a, b]) {
      await admin.withTenant(t.id, (tx) =>
        tx.insert(memberships).values({ tenantId: t.id, userId, role: "owner" }),
      );
    }
    const rows = await membershipsForUser(app.pool, userId);
    expect(rows.map((r) => r.tenantSlug).sort()).toEqual(["rls-juniper", "rls-stonecrop"]);
    expect(await membershipsForUser(app.pool, randomUUID())).toEqual([]);
  });

  it("the app can't read memberships directly without a tenant", async () => {
    const { rows } = await app.pool.query<{ n: number }>(
      "select count(*)::int as n from memberships",
    );
    expect(rows[0]!.n).toBe(0);
  });

  it("users are global and read-only to the app: nothing in them names a business or role", async () => {
    await app.pool.query("select id, email from users limit 1");
    expect(await codeOf(app.withTenant(a.id, (tx) => tx.update(users).set({ name: "x" })))).toBe(
      "42501",
    );
    const { rows } = await admin.pool.query<{ column_name: string }>(
      "select column_name from information_schema.columns where table_name = 'users' order by 1",
    );
    expect(rows.map((r) => r.column_name)).toEqual([
      "created_at",
      "email",
      "email_verified",
      "id",
      "image",
      "name",
      "updated_at",
    ]);
  });
});
