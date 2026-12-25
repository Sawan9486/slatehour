// Reads the system catalogs and lists every way the schema breaks the tenant-isolation rules
// (docs/ARCHITECTURE.md section 4). Generic on purpose: any table with a
// tenant_id column is checked, so a table added in a later phase fails until it follows them.

import type pg from "pg";

/** The one table with a tenant_id column and no row security. See schema.ts: the webhook
 * arrives before the tenant is known, so the row is written outside withTenant and tenant_id is
 * filled in afterwards. It holds event IDs and timestamps only, no tenant data. */
export const RLS_EXCEPTIONS = new Set(["payment_events"]);

export const TENANT_EXPR =
  "(tenant_id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)";
export const TENANT_ROW_EXPR =
  "(id = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)";

type Table = { oid: number; name: string; rls: boolean; force: boolean };
type Col = { table: string; name: string; attnum: number; type: string; notnull: boolean };
type Policy = {
  table: string;
  name: string;
  cmd: string;
  permissive: boolean;
  roles: string[];
  qual: string | null;
  check: string | null;
};
type Fk = {
  table: string;
  name: string;
  ref: string;
  cols: string[];
  refCols: string[];
};

export async function catalogProblems(db: pg.Pool | pg.PoolClient): Promise<string[]> {
  const tables = (
    await db.query<Table>(`
      select c.oid::int as oid, c.relname as name, c.relrowsecurity as rls,
             c.relforcerowsecurity as force
      from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
      order by c.relname`)
  ).rows;
  const cols = (
    await db.query<Col>(`
      select c.relname as table, a.attname as name, a.attnum::int as attnum,
             format_type(a.atttypid, a.atttypmod) as type, a.attnotnull as notnull
      from pg_attribute a join pg_class c on c.oid = a.attrelid
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
        and a.attnum > 0 and not a.attisdropped`)
  ).rows;
  const policies = (
    await db.query<Policy>(`
      select c.relname as table, p.polname as name, p.polcmd as cmd,
             p.polpermissive as permissive,
             array(select case when r = 0 then 'public' else r::regrole::text end
                   from unnest(p.polroles) r) as roles,
             pg_get_expr(p.polqual, p.polrelid) as qual,
             pg_get_expr(p.polwithcheck, p.polrelid) as check
      from pg_policy p join pg_class c on c.oid = p.polrelid
      where c.relnamespace = 'public'::regnamespace`)
  ).rows;
  const fks = (
    await db.query<Fk>(`
      select c.relname as table, k.conname as name, r.relname as ref,
             array(select a.attname::text from unnest(k.conkey) with ordinality u(n, i)
                   join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.n
                   order by u.i) as cols,
             array(select a.attname::text from unnest(k.confkey) with ordinality u(n, i)
                   join pg_attribute a on a.attrelid = k.confrelid and a.attnum = u.n
                   order by u.i) as "refCols"
      from pg_constraint k
      join pg_class c on c.oid = k.conrelid
      join pg_class r on r.oid = k.confrelid
      where k.contype = 'f' and c.relnamespace = 'public'::regnamespace`)
  ).rows;
  const leadingIndexCols = (
    await db.query<{ table: string; first: string }>(`
      select c.relname as table, a.attname as first
      from pg_index i
      join pg_class c on c.oid = i.indrelid
      join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
      where c.relnamespace = 'public'::regnamespace`)
  ).rows;

  const colsOf = (t: string) => cols.filter((c) => c.table === t);
  const isTenantTable = (t: string) => colsOf(t).some((c) => c.name === "tenant_id");
  const problems: string[] = [];

  for (const t of tables) {
    const tenantCol = colsOf(t.name).find((c) => c.name === "tenant_id");
    if (t.name === "tenants") {
      if (!t.rls || !t.force) problems.push("tenants: row security must be enabled and forced");
      const own = policies.filter((p) => p.table === "tenants" && p.name === "tenant_isolation");
      if (own.length !== 1 || own[0]!.qual !== TENANT_ROW_EXPR || own[0]!.check !== TENANT_ROW_EXPR)
        problems.push("tenants: needs the tenant_isolation policy on id");
      continue;
    }
    if (!tenantCol) continue;
    if (RLS_EXCEPTIONS.has(t.name)) continue;

    const name = t.name;
    if (tenantCol.type !== "uuid" || !tenantCol.notnull)
      problems.push(`${name}: tenant_id must be uuid not null`);
    if (!t.rls) problems.push(`${name}: row security is not enabled`);
    if (!t.force) problems.push(`${name}: row security is not forced`);

    const own = policies.filter((p) => p.table === name);
    const tenantPolicies = own.filter((p) => p.roles.length === 1 && p.roles[0] === "public");
    const tp = tenantPolicies[0];
    if (tenantPolicies.length !== 1 || !tp) {
      problems.push(`${name}: needs exactly one tenant policy for all roles`);
    } else {
      if (tp.cmd !== "*" || !tp.permissive)
        problems.push(`${name}: the tenant policy must be permissive and cover all commands`);
      if (tp.qual !== TENANT_EXPR) problems.push(`${name}: tenant policy USING is wrong`);
      if (tp.check !== TENANT_EXPR) problems.push(`${name}: tenant policy WITH CHECK is wrong`);
    }
    for (const p of own) {
      if (p === tp) continue;
      const lookupRead = p.cmd === "r" && p.roles.length === 1 && p.roles[0] === "slatehour_lookup";
      if (!lookupRead) problems.push(`${name}: unexpected policy ${p.name}`);
    }

    if (!leadingIndexCols.some((i) => i.table === name && i.first === "tenant_id"))
      problems.push(`${name}: no index starts with tenant_id`);

    const own_fks = fks.filter((f) => f.table === name);
    const toTenants = own_fks.some(
      (f) => f.ref === "tenants" && f.cols.join() === "tenant_id" && f.refCols.join() === "id",
    );
    if (!toTenants) problems.push(`${name}: tenant_id has no foreign key to tenants`);

    for (const f of own_fks) {
      if (f.ref === "tenants" || !isTenantTable(f.ref)) continue;
      const i = f.cols.indexOf("tenant_id");
      if (i < 0 || f.refCols[i] !== "tenant_id")
        problems.push(`${name}: ${f.name} must be a composite key on (tenant_id, …)`);
    }
    // Every uuid reference column is covered by a foreign key, so none can point anywhere.
    for (const c of colsOf(name)) {
      if (c.type !== "uuid" || c.name === "id" || c.name === "tenant_id" || !c.name.endsWith("_id"))
        continue;
      if (!own_fks.some((f) => f.cols.includes(c.name)))
        problems.push(`${name}: ${c.name} has no foreign key`);
    }
  }
  return problems;
}
