// The database's shape as Postgres reports it, for `pnpm db:check`: it compares a live database
// with one freshly built from db/migrations and lists every difference.
//
// Why: drizzle's migrator never re-runs a migration it has applied, so an applied migration that
// is later edited leaves older databases on the old definition with nothing to say so. That is
// how a development database once kept a stricter bookings_hold_check.
//
// Covers the owner's schemas (public, lookup, drizzle): columns, constraints (check, exclusion,
// foreign key, unique, primary key), indexes, row-security flags, policies, functions, triggers,
// privileges on tables, columns, functions and schemas, extensions, and the applied migration
// hashes. Objects that belong to an extension (btree_gist, citext) are left out: the extension's
// version covers them.

import pg from "pg";

export const CHECKED_SCHEMAS = ["public", "lookup", "demo", "drizzle"] as const;

/** One entry per object: a stable key (kind and name) and its definition. */
export type SchemaShape = Map<string, string>;

export type SchemaDifference =
  | { key: string; kind: "missing"; expected: string }
  | { key: string; kind: "extra"; actual: string }
  | { key: string; kind: "changed"; expected: string; actual: string };

type Row = { key: string; def: string | null };

// Every query returns (key, def). $1 is the schema list. Objects created by an extension are
// skipped through pg_depend (deptype 'e').
const QUERIES: readonly string[] = [
  // Columns: type, nullability, default, identity and generation.
  `select 'column ' || n.nspname || '.' || c.relname || '.' || a.attname as key,
          format_type(a.atttypid, a.atttypmod)
            || case when a.attnotnull then ' not null' else '' end
            || coalesce(' default ' || pg_get_expr(d.adbin, d.adrelid), '')
            || case when a.attidentity <> '' then ' identity ' || a.attidentity::text else '' end
            || case when a.attgenerated <> '' then ' generated ' || a.attgenerated::text else '' end
            as def
     from pg_attribute a
     join pg_class c on c.oid = a.attrelid
     join pg_namespace n on n.oid = c.relnamespace
     left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
     where n.nspname = any($1::text[]) and c.relkind in ('r', 'p', 'v', 'm')
       and a.attnum > 0 and not a.attisdropped
       and not exists (select 1 from pg_depend e where e.objid = c.oid and e.deptype = 'e')`,
  // Constraints of every kind, as Postgres would write them.
  `select 'constraint ' || n.nspname || '.' || c.relname || '.' || k.conname as key,
          k.contype::text || ' ' || pg_get_constraintdef(k.oid)
            || case when k.convalidated then '' else ' not valid' end as def
     from pg_constraint k
     join pg_class c on c.oid = k.conrelid
     join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = any($1::text[])`,
  // Indexes, including those behind constraints.
  `select 'index ' || schemaname || '.' || indexname as key, indexdef as def
     from pg_indexes where schemaname = any($1::text[])`,
  // Tables, views and sequences, with row security switched on and forced.
  `select 'relation ' || n.nspname || '.' || c.relname as key,
          c.relkind::text || ' rls=' || c.relrowsecurity || ' force=' || c.relforcerowsecurity
            || ' owner=' || pg_get_userbyid(c.relowner) as def
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = any($1::text[]) and c.relkind in ('r', 'p', 'v', 'm', 'S')
       and not exists (select 1 from pg_depend e where e.objid = c.oid and e.deptype = 'e')`,
  // Row-security policies.
  `select 'policy ' || schemaname || '.' || tablename || '.' || policyname as key,
          permissive || ' ' || cmd || ' to ' || array_to_string(array(select unnest(roles) order by 1), ',')
            || ' using (' || coalesce(qual, '') || ') check (' || coalesce(with_check, '') || ')' as def
     from pg_policies where schemaname = any($1::text[])`,
  // Functions (not the extensions').
  `select 'function ' || n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as key,
          pg_get_functiondef(p.oid) || ' owner=' || pg_get_userbyid(p.proowner) as def
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = any($1::text[]) and p.prokind in ('f', 'p')
       and not exists (select 1 from pg_depend e where e.objid = p.oid and e.deptype = 'e')`,
  // Triggers written by us (not the ones behind foreign keys).
  `select 'trigger ' || n.nspname || '.' || c.relname || '.' || t.tgname as key,
          pg_get_triggerdef(t.oid) || ' enabled=' || t.tgenabled::text as def
     from pg_trigger t join pg_class c on c.oid = t.tgrelid
     join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = any($1::text[]) and not t.tgisinternal`,
  // Privileges on tables, views and sequences.
  `select 'grant ' || n.nspname || '.' || c.relname || ' to ' ||
            case when x.grantee = 0 then 'public' else pg_get_userbyid(x.grantee) end as key,
          string_agg(x.privilege_type || case when x.is_grantable then '*' else '' end, ','
                     order by x.privilege_type) as def
     from pg_class c join pg_namespace n on n.oid = c.relnamespace,
          aclexplode(c.relacl) x
     where n.nspname = any($1::text[])
     group by 1`,
  // Privileges on single columns.
  `select 'grant ' || n.nspname || '.' || c.relname || '.' || a.attname || ' to ' ||
            case when x.grantee = 0 then 'public' else pg_get_userbyid(x.grantee) end as key,
          string_agg(x.privilege_type, ',' order by x.privilege_type) as def
     from pg_attribute a join pg_class c on c.oid = a.attrelid
     join pg_namespace n on n.oid = c.relnamespace,
          aclexplode(a.attacl) x
     where n.nspname = any($1::text[]) and a.attacl is not null
     group by 1`,
  // Privileges on functions.
  `select 'grant function ' || n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ') to ' ||
            case when x.grantee = 0 then 'public' else pg_get_userbyid(x.grantee) end as key,
          string_agg(x.privilege_type, ',' order by x.privilege_type) as def
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
          aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
     where n.nspname = any($1::text[])
       and not exists (select 1 from pg_depend e where e.objid = p.oid and e.deptype = 'e')
     group by 1`,
  // Schemas: owner and privileges. A new database's public schema belongs to pg_database_owner, a
  // built-in role whose only member is the database's owner; a rebuilt one belongs to that owner
  // by name. They are the same role here, so the built-in one is written as the owner it stands for.
  `with role as (
       select r.oid, case when r.rolname = 'pg_database_owner'
                          then (select pg_get_userbyid(d.datdba) from pg_database d
                                 where d.datname = current_database())
                          else r.rolname end as name
         from pg_roles r)
     select 'schema ' || n.nspname as key,
          'owner=' || (select name from role where oid = n.nspowner) || ' acl=' || coalesce(
            (select string_agg(case when x.grantee = 0 then 'public'
                                    else (select name from role where oid = x.grantee) end
                               || ':' || x.privilege_type, ',' order by 1)
               from aclexplode(n.nspacl) x), '') as def
     from pg_namespace n where n.nspname = any($1::text[])`,
  // Extensions and their versions.
  `select 'extension ' || extname as key, extversion || ' in ' || extnamespace::regnamespace::text as def
     from pg_extension where extname <> 'plpgsql'`,
];

// The applied migrations, in order, by the hash drizzle stores: an edited migration shows here
// even when it changed nothing the queries above can see. The key is the file's number (0001 is
// 0001_schema.sql).
const MIGRATIONS = `
  select 'migration ' || lpad((row_number() over (order by created_at, id) - 1)::text, 4, '0') as key,
         hash || ' at ' || created_at as def
    from drizzle.__drizzle_migrations`;

/** Reads the shape of the database the client is connected to. */
export async function readSchemaShape(client: pg.ClientBase | pg.Pool): Promise<SchemaShape> {
  const shape: SchemaShape = new Map();
  const add = (rows: Row[]) => {
    for (const row of rows) shape.set(row.key, row.def ?? "");
  };
  for (const query of QUERIES) {
    add((await client.query<Row>(query, query.includes("$1") ? [CHECKED_SCHEMAS] : [])).rows);
  }
  const { rows } = await client.query<{ present: boolean }>(
    "select to_regclass('drizzle.__drizzle_migrations') is not null as present",
  );
  if (rows[0]?.present) add((await client.query<Row>(MIGRATIONS)).rows);
  return shape;
}

/** Every difference between what the migrations build and what the live database has. */
export function compareSchemaShapes(
  expected: SchemaShape,
  actual: SchemaShape,
): SchemaDifference[] {
  const differences: SchemaDifference[] = [];
  const keys = [...new Set([...expected.keys(), ...actual.keys()])].sort();
  for (const key of keys) {
    const want = expected.get(key);
    const have = actual.get(key);
    if (want === undefined && have !== undefined)
      differences.push({ key, kind: "extra", actual: have });
    else if (want !== undefined && have === undefined)
      differences.push({ key, kind: "missing", expected: want });
    else if (want !== have)
      differences.push({ key, kind: "changed", expected: want!, actual: have! });
  }
  return differences;
}

/** Plain lines for a terminal or a CI log. Definitions only, never connection details. */
export function describeDifferences(differences: readonly SchemaDifference[]): string[] {
  return differences.map((d) => {
    if (d.kind === "missing") return `missing  ${d.key}\n  migrations: ${d.expected}`;
    if (d.kind === "extra") return `extra    ${d.key}\n  live:       ${d.actual}`;
    return `changed  ${d.key}\n  migrations: ${d.expected}\n  live:       ${d.actual}`;
  });
}
