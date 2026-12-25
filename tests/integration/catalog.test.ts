// The schema follows the isolation rules, and a table that doesn't is caught. Also the roles, the
// grants, default privileges and the lookup functions.
import type { Database } from "@/lib/db/client";
import { catalogProblems } from "./catalog";
import { adminDb } from "./helpers";

let admin: Database;
beforeAll(() => {
  admin = adminDb();
});
afterAll(async () => {
  await admin.end();
});

const q = async <T extends object>(text: string): Promise<T[]> =>
  (await admin.pool.query<T>(text)).rows;

describe("tenant isolation rules in the catalog", () => {
  it("every tenant table has forced row security, its policy, an index and composite keys", async () => {
    expect(await catalogProblems(admin.pool)).toEqual([]);
  });

  it("covers every table with a tenant_id column except payment_events", async () => {
    const rows = await q<{ name: string; rls: boolean }>(`
      select c.relname as name, c.relforcerowsecurity as rls
      from pg_class c join pg_attribute a on a.attrelid = c.oid
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
        and a.attname = 'tenant_id' order by 1`);
    expect(rows.filter((r) => !r.rls).map((r) => r.name)).toEqual(["payment_events"]);
    expect(rows.map((r) => r.name)).toEqual([
      "billing_subscriptions",
      "booking_events",
      "bookings",
      "breaks",
      "clients",
      "email_log",
      "memberships",
      "payment_events",
      "services",
      "staff",
      "staff_services",
      "time_off",
      "working_hours",
    ]);
  });

  it("fails for a table added later without the rules (planted, rolled back)", async () => {
    const client = await admin.pool.connect();
    try {
      await client.query("begin");
      await client.query(`
        create table planted_notes (
          id uuid primary key default gen_random_uuid(),
          tenant_id uuid not null references tenants (id),
          booking_id uuid,
          staff_id uuid,
          body text
        )`);
      await client.query(
        "alter table planted_notes add foreign key (staff_id) references staff (id)",
      );
      const problems = (await catalogProblems(client)).filter((p) => p.startsWith("planted_notes"));
      expect(problems).toEqual([
        "planted_notes: row security is not enabled",
        "planted_notes: row security is not forced",
        "planted_notes: needs exactly one tenant policy for all roles",
        "planted_notes: no index starts with tenant_id",
        expect.stringMatching(/^planted_notes: planted_notes_staff_id_fkey must be a composite/),
        "planted_notes: booking_id has no foreign key",
      ]);

      // Following the rules clears every problem.
      await client.query(`
        alter table planted_notes drop constraint planted_notes_staff_id_fkey;
        alter table planted_notes drop column booking_id;
        alter table planted_notes add foreign key (tenant_id, staff_id) references staff (tenant_id, id);
        create index on planted_notes (tenant_id);
        alter table planted_notes enable row level security;
        alter table planted_notes force row level security;
        create policy tenant_isolation on planted_notes
          using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
          with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);`);
      expect(await catalogProblems(client)).toEqual([]);
    } finally {
      await client.query("rollback");
      client.release();
    }
  });
});

describe("roles", () => {
  type Role = {
    rolname: string;
    rolsuper: boolean;
    rolbypassrls: boolean;
    rolcreaterole: boolean;
    rolcreatedb: boolean;
    rolcanlogin: boolean;
    rolreplication: boolean;
  };
  const roles = () =>
    q<Role>(`select rolname, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolcanlogin,
                    rolreplication
             from pg_roles where rolname like 'slatehour%' order by 1`);

  it("no slatehour role is a superuser or has BYPASSRLS", async () => {
    const all = await roles();
    expect(all.map((r) => r.rolname)).toEqual([
      "slatehour_app",
      "slatehour_lookup",
      "slatehour_owner",
    ]);
    for (const r of all) {
      expect({ role: r.rolname, superuser: r.rolsuper, bypassrls: r.rolbypassrls }).toEqual({
        role: r.rolname,
        superuser: false,
        bypassrls: false,
      });
      expect(r.rolreplication).toBe(false);
    }
  });

  it("the app role can log in and nothing else", async () => {
    const app = (await roles()).find((r) => r.rolname === "slatehour_app")!;
    expect(app).toMatchObject({ rolcanlogin: true, rolcreaterole: false, rolcreatedb: false });
    const lookup = (await roles()).find((r) => r.rolname === "slatehour_lookup")!;
    expect(lookup.rolcanlogin).toBe(false);
  });

  it("the app role is a member of no other role", async () => {
    const rows = await q<{ role: string }>(`
      select roleid::regrole::text as role from pg_auth_members
      where member = 'slatehour_app'::regrole`);
    expect(rows).toEqual([]);
  });

  it("the owner can switch to the lookup role but does not inherit from it", async () => {
    const rows = await q<{ inherit: boolean; set: boolean }>(`
      select inherit_option as inherit, set_option as set from pg_auth_members
      where roleid = 'slatehour_lookup'::regrole and member = 'slatehour_owner'::regrole
        and set_option`);
    expect(rows).toEqual([{ inherit: false, set: true }]);
  });
});

describe("grants", () => {
  // The whole of what slatehour_app may do to tables. Every table in public must be listed, so a
  // new table forces a decision here.
  const APP_TABLE_GRANTS: Record<string, string[]> = {
    // Sign-in (Better Auth, migrations 0006-0007): accounts is required by its schema and read
    // at sign-out, but never written (no providers, no passwords).
    accounts: ["SELECT"],
    auth_rate_limits: ["DELETE", "INSERT", "SELECT", "UPDATE"],
    billing_subscriptions: ["INSERT", "SELECT", "UPDATE"],
    booking_events: ["INSERT", "SELECT"],
    bookings: ["INSERT", "SELECT", "UPDATE"],
    breaks: ["DELETE", "INSERT", "SELECT", "UPDATE"],
    clients: ["INSERT", "SELECT", "UPDATE"],
    email_log: ["DELETE", "INSERT", "SELECT", "UPDATE"],
    job_runs: ["DELETE", "INSERT", "SELECT", "UPDATE"],
    memberships: ["SELECT"],
    payment_events: ["INSERT", "SELECT", "UPDATE"],
    rate_limits: ["DELETE", "INSERT", "SELECT", "UPDATE"],
    services: ["INSERT", "SELECT", "UPDATE"],
    staff: ["INSERT", "SELECT", "UPDATE"],
    staff_services: ["DELETE", "INSERT", "SELECT"],
    tenants: ["SELECT"],
    time_off: ["DELETE", "INSERT", "SELECT", "UPDATE"],
    sessions: ["DELETE", "INSERT", "SELECT"],
    users: ["SELECT"],
    verifications: ["DELETE", "INSERT", "SELECT"],
    working_hours: ["DELETE", "INSERT", "SELECT", "UPDATE"],
  };
  const TENANT_UPDATE_COLUMNS = [
    "accent_hex",
    "address",
    "billing_event_at",
    "billing_subscription_id",
    "cancellation_window_hours",
    "cover_url",
    "email",
    "horizon_days",
    "intro",
    "logo_url",
    "min_notice_minutes",
    "name",
    "past_due_since",
    "phone",
    "plan",
    "slot_step_minutes",
    "subscription_status",
    "updated_at",
  ];

  type Grant = { table: string; grantee: string; privilege: string };
  const tableGrants = () =>
    q<Grant>(`
      select c.relname as table,
             case when g.grantee = 0 then 'public' else g.grantee::regrole::text end as grantee,
             g.privilege_type as privilege
      from pg_class c, aclexplode(c.relacl) g
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
        and g.grantee <> c.relowner
      order by 1, 3`);

  it("slatehour_app has exactly the listed table privileges", async () => {
    const tables = await q<{ name: string }>(
      "select relname as name from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1",
    );
    expect(tables.map((t) => t.name)).toEqual(Object.keys(APP_TABLE_GRANTS).sort());

    const actual: Record<string, string[]> = Object.fromEntries(
      tables.map((t) => [t.name, [] as string[]]),
    );
    for (const g of await tableGrants()) {
      if (g.grantee === "slatehour_app") actual[g.table]!.push(g.privilege);
    }
    for (const list of Object.values(actual)) list.sort();
    expect(actual).toEqual(APP_TABLE_GRANTS);
  });

  it("nobody but the owner has TRUNCATE, REFERENCES or TRIGGER, and PUBLIC has nothing", async () => {
    const grants = await tableGrants();
    expect(
      grants.filter((g) => ["TRUNCATE", "REFERENCES", "TRIGGER"].includes(g.privilege)),
    ).toEqual([]);
    expect(grants.filter((g) => g.grantee === "public")).toEqual([]);
    expect(new Set(grants.map((g) => g.grantee))).toEqual(new Set(["slatehour_app"]));
  });

  it("column grants: tenants settings for the app, public columns for the lookup role", async () => {
    const rows = await q<Grant & { column: string }>(`
      select c.relname as table, a.attname as column,
             g.grantee::regrole::text as grantee, g.privilege_type as privilege
      from pg_attribute a join pg_class c on c.oid = a.attrelid, aclexplode(a.attacl) g
      where c.relnamespace = 'public'::regnamespace and a.attacl is not null
      order by 1, 3, 4, 2`);
    const pick = (table: string, grantee: string, privilege: string) =>
      rows
        .filter((r) => r.table === table && r.grantee === grantee && r.privilege === privilege)
        .map((r) => r.column);
    expect(pick("tenants", "slatehour_app", "UPDATE")).toEqual(TENANT_UPDATE_COLUMNS);
    expect(pick("tenants", "slatehour_lookup", "SELECT")).toEqual([
      "accent_hex",
      "address",
      "cover_url",
      "email",
      "id",
      "intro",
      "logo_url",
      "name",
      "phone",
      "slug",
      "timezone",
    ]);
    expect(pick("memberships", "slatehour_lookup", "SELECT")).toEqual([
      "role",
      "staff_id",
      "tenant_id",
      "user_id",
    ]);
    const others = rows.filter(
      (r) =>
        !(r.table === "tenants" && r.grantee === "slatehour_app" && r.privilege === "UPDATE") &&
        !(r.grantee === "slatehour_lookup" && r.privilege === "SELECT"),
    );
    expect(others).toEqual([]);
  });

  it("database and schemas: connect for the app, no CREATE or TEMPORARY, nothing for PUBLIC", async () => {
    const db = await q<{ grantee: string; privilege: string }>(`
      select case when g.grantee = 0 then 'public' else g.grantee::regrole::text end as grantee,
             g.privilege_type as privilege
      from pg_database d, aclexplode(d.datacl) g
      where d.datname = current_database() and g.grantee <> d.datdba`);
    expect(db).toEqual([{ grantee: "slatehour_app", privilege: "CONNECT" }]);

    const schemas = await q<{ schema: string; grantee: string; privilege: string }>(`
      select n.nspname as schema,
             case when g.grantee = 0 then 'public' else g.grantee::regrole::text end as grantee,
             g.privilege_type as privilege
      from pg_namespace n, aclexplode(n.nspacl) g
      where n.nspname in ('public', 'lookup', 'demo') and g.grantee <> n.nspowner
      order by 1, 2, 3`);
    expect(schemas).toEqual([
      { schema: "demo", grantee: "slatehour_app", privilege: "USAGE" },
      { schema: "lookup", grantee: "slatehour_app", privilege: "USAGE" },
      { schema: "lookup", grantee: "slatehour_lookup", privilege: "CREATE" },
      { schema: "lookup", grantee: "slatehour_lookup", privilege: "USAGE" },
      { schema: "public", grantee: "slatehour_app", privilege: "USAGE" },
      { schema: "public", grantee: "slatehour_lookup", privilege: "USAGE" },
    ]);
  });

  it("default privileges open nothing: no table grants, and no EXECUTE for PUBLIC", async () => {
    const rows = await q<{ owner: string; type: string; acl: string }>(`
      select d.defaclrole::regrole::text as owner, d.defaclobjtype as type,
             coalesce(d.defaclacl::text, '') as acl
      from pg_default_acl d`);
    // One entry: functions made by the owner carry only the owner's own EXECUTE.
    expect(rows).toEqual([
      { owner: "slatehour_owner", type: "f", acl: "{slatehour_owner=X/slatehour_owner}" },
    ]);
  });

  it("a table the owner creates later is closed to the app until granted (rolled back)", async () => {
    const client = await admin.pool.connect();
    try {
      await client.query("begin");
      await client.query("create table planted_later (id int)");
      const { rows } = await client.query<{ n: number }>(
        "select count(*)::int as n from pg_class c, aclexplode(c.relacl) g where c.relname = 'planted_later' and g.grantee <> c.relowner",
      );
      expect(rows[0]!.n).toBe(0);
      const fn = await client.query<{ public: boolean }>(`
        create function public.planted_fn() returns int language sql as 'select 1';
        select has_function_privilege('slatehour_app', 'public.planted_fn()', 'execute') as public`);
      expect((fn as unknown as { rows: { public: boolean }[] }[])[1]!.rows[0]!.public).toBe(false);
    } finally {
      await client.query("rollback");
      client.release();
    }
  });
});

describe("lookup functions", () => {
  type Fn = {
    name: string;
    owner: string;
    secdef: boolean;
    config: string[];
    acl: string;
    args: string[];
    src: string;
  };
  const fns = () =>
    q<Fn>(`
      select p.proname as name, p.proowner::regrole::text as owner, p.prosecdef as secdef,
             p.proconfig as config, p.proacl::text as acl,
             coalesce(p.proargnames, '{}') as args, p.prosrc as src
      from pg_proc p where p.pronamespace = 'lookup'::regnamespace order by 1`);

  it("are security definer with an empty search_path, owned by slatehour_lookup, callable by the app only", async () => {
    const all = await fns();
    expect(all.map((f) => f.name)).toEqual([
      "memberships_for_user",
      "tenant_ids",
      "tenant_public_by_slug",
    ]);
    for (const f of all) {
      expect(f.owner).toBe("slatehour_lookup");
      expect(f.secdef).toBe(true);
      expect(f.config).toEqual(['search_path=""']);
      expect(f.acl).toBe("{slatehour_lookup=X/slatehour_lookup,slatehour_app=X/slatehour_lookup}");
      // Schema-qualified: every table reference is public.<table>.
      expect(f.src).not.toMatch(/\b(from|join)\s+(?!public\.)\w+/i);
    }
  });

  it("demo.clear_tenant takes no argument, names no tenant but the current one, app only", async () => {
    const [fn] = await q<Fn>(`
      select p.proname as name, p.proowner::regrole::text as owner, p.prosecdef as secdef,
             p.proconfig as config, p.proacl::text as acl,
             coalesce(p.proargnames, '{}') as args, p.prosrc as src
      from pg_proc p where p.pronamespace = 'demo'::regnamespace`);
    expect(fn).toMatchObject({
      owner: "slatehour_owner",
      secdef: true,
      config: ['search_path=""'],
      acl: "{slatehour_owner=X/slatehour_owner,slatehour_app=X/slatehour_owner}",
      args: [],
    });
    expect(fn!.src).toMatch(/where id = t and is_demo for update/);
    // Every delete is limited to that tenant.
    const deletes = fn!.src.split("delete from").slice(1);
    expect(deletes.length).toBeGreaterThan(8);
    for (const d of deletes) expect(d.split(";")[0]).toMatch(/tenant_id = t\b/);
  });

  it("return only the columns they need", async () => {
    const [members, ids, slug] = await fns();
    // For the scheduled jobs (migration 0008): IDs and nothing else.
    expect(ids!.args).toEqual(["id"]);
    expect(slug!.args).toEqual([
      "p_slug",
      "id",
      "slug",
      "name",
      "timezone",
      "phone",
      "email",
      "address",
      "intro",
      "accent_hex",
      "logo_url",
      "cover_url",
    ]);
    expect(members!.args).toEqual([
      "p_user_id",
      "tenant_id",
      "tenant_slug",
      "tenant_name",
      "role",
      "staff_id",
    ]);
  });

  it("are the only functions outside the extensions, and no other schema has any", async () => {
    const rows = await q<{ schema: string; name: string }>(`
      select n.nspname as schema, p.proname as name
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname not in ('pg_catalog', 'information_schema')
        and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
      order by 1, 2`);
    expect(rows).toEqual([
      { schema: "demo", name: "clear_tenant" },
      { schema: "lookup", name: "memberships_for_user" },
      { schema: "lookup", name: "tenant_ids" },
      { schema: "lookup", name: "tenant_public_by_slug" },
    ]);
  });
});
