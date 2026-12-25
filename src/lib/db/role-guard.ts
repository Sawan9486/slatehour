import type pg from "pg";

export type RoleFacts = { superuser: boolean; bypassRls: boolean; ownsTables: boolean };

/** What is wrong with the role the app connects as, in plain words. Empty when it is safe. */
export function roleProblems(facts: RoleFacts): string[] {
  const problems: string[] = [];
  if (facts.superuser) problems.push("is a superuser");
  if (facts.bypassRls) problems.push("has BYPASSRLS");
  if (facts.ownsTables) problems.push("owns the tables (or is a member of the role that does)");
  return problems;
}

export async function readRoleFacts(pool: pg.Pool): Promise<RoleFacts> {
  const { rows } = await pool.query<{
    superuser: boolean;
    bypass_rls: boolean;
    owns_tables: boolean;
  }>(`
    select r.rolsuper as superuser,
           r.rolbypassrls as bypass_rls,
           exists (
             select 1
             from pg_class c
             join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relkind in ('r', 'p')
               and pg_has_role(current_user, c.relowner, 'MEMBER')
           ) as owns_tables
    from pg_roles r
    where r.rolname = current_user
  `);
  const row = rows[0];
  if (!row) throw new Error("Could not read the database role.");
  return { superuser: row.superuser, bypassRls: row.bypass_rls, ownsTables: row.owns_tables };
}

export class UnsafeDatabaseRoleError extends Error {
  constructor(problems: string[]) {
    super(
      `Refusing to serve: the DATABASE_URL role ${problems.join(", ")}. Row security would not ` +
        "protect tenants. Connect as slatehour_app.",
    );
    this.name = "UnsafeDatabaseRoleError";
  }
}

export async function assertSafeAppRole(pool: pg.Pool): Promise<void> {
  const problems = roleProblems(await readRoleFacts(pool));
  if (problems.length > 0) throw new UnsafeDatabaseRoleError(problems);
}
