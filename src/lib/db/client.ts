// The raw database client. Only src/lib/db (and later src/lib/auth) may import this file or `pg`:
// eslint.config.mjs enforces it. Everything else goes through withTenant or the lookup helpers in
// src/lib/db/index.ts, so every tenant query runs under row security.

import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

export { schema };
export type Tx = NodePgDatabase<typeof schema>;

export type PoolOptions = { max?: number };

/**
 * Driver seam. node-postgres everywhere. At deployment the Neon serverless Pool
 * (WebSocket, same Pool/PoolClient API, session-capable so set_config and transactions work)
 * goes here, chosen by the URL; nothing else changes.
 */
export function createPool(connectionString: string, options: PoolOptions = {}): pg.Pool {
  const pool = new pg.Pool({
    connectionString,
    max: options.max ?? 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
    application_name: "slatehour",
  });
  // An idle connection closed by the server (a restart, or Neon suspending) is reported here.
  // Without a listener Node treats it as uncaught and exits. The pool has already dropped that
  // client; the next query opens a new one.
  pool.on("error", logDroppedConnection);
  return pool;
}

/** One short line, never the URL or credentials. */
export function logDroppedConnection(error: unknown): void {
  const code =
    typeof error === "object" && error && "code" in error ? ` (${String(error.code)})` : "";
  console.error(`Database connection closed by the server${code}; it will be replaced.`);
}

/** Clears a session-level tenant setting. Outside a transaction it takes effect at once. */
const CLEAR_TENANT = "reset app.tenant_id";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class TenantIdError extends Error {
  constructor() {
    super("withTenant needs a tenant ID in UUID form.");
    this.name = "TenantIdError";
  }
}

export class ClosedTransactionError extends Error {
  constructor() {
    super(
      "This withTenant transaction has ended. Await every query inside the callback; a handle " +
        "kept after it could run on a reused connection in another tenant's transaction.",
    );
    this.name = "ClosedTransactionError";
  }
}

/** True for ClosedTransactionError, also when Drizzle has wrapped it as the cause. */
export function isClosedTransactionError(error: unknown): boolean {
  for (let e: unknown = error, depth = 0; e && depth < 4; depth += 1) {
    if (e instanceof ClosedTransactionError) return true;
    e = typeof e === "object" && "cause" in e ? (e as { cause: unknown }).cause : undefined;
  }
  return false;
}

/** The client handed to Drizzle: its query() throws once the transaction is over. */
function guardClient(client: pg.PoolClient, state: { open: boolean }): pg.PoolClient {
  return new Proxy(client, {
    get(target, prop) {
      const value: unknown = Reflect.get(target, prop, target);
      if (prop === "query") {
        return (...args: unknown[]) => {
          if (!state.open) throw new ClosedTransactionError();
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** Blocks tx.transaction(): Drizzle would send BEGIN/COMMIT and end our transaction early. */
function guardTx(tx: Tx): Tx {
  return new Proxy(tx, {
    get(target, prop, receiver) {
      if (prop === "transaction") {
        return () => {
          throw new Error("Nested transactions aren't supported inside withTenant.");
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

/**
 * Runs fn in one transaction with app.tenant_id set for that transaction only
 * (set_config(..., true)), so row security limits every query to this tenant. The setting ends
 * with the transaction, before the connection goes back to the pool. Any use of tx after fn has
 * settled throws ClosedTransactionError.
 */
export async function withTenantOn<T>(
  pool: pg.Pool,
  tenantId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  if (typeof tenantId !== "string" || !UUID.test(tenantId)) throw new TenantIdError();
  const client = await pool.connect();
  // While checked out the pool's own listener is detached, so a connection dropped mid-
  // transaction would be uncaught too. The query in flight still fails and is rethrown below.
  client.on("error", logDroppedConnection);
  const state = { open: true };
  let broken: Error | undefined;
  try {
    await client.query("begin");
    await client.query("select set_config('app.tenant_id', $1, true)", [tenantId]);
    const tx = guardTx(drizzle({ client: guardClient(client, state), schema }));
    const result = await fn(tx);
    state.open = false;
    // The reset rides with the commit (one round trip): if fn set app.tenant_id for the session
    // (set_config(..., false), or a raw commit and then a setting), it ends here, before the
    // connection goes back to the pool.
    await client.query(`commit; ${CLEAR_TENANT}`);
    return result;
  } catch (error) {
    state.open = false;
    try {
      await client.query(`rollback; ${CLEAR_TENANT}`);
    } catch (rollbackError) {
      // A connection that can't roll back or clear the setting is destroyed, not pooled.
      broken = rollbackError instanceof Error ? rollbackError : new Error("rollback failed");
    }
    throw error;
  } finally {
    state.open = false;
    client.removeListener("error", logDroppedConnection);
    client.release(broken);
  }
}

export type Database = {
  pool: pg.Pool;
  withTenant: <T>(tenantId: string, fn: (tx: Tx) => Promise<T>) => Promise<T>;
  end: () => Promise<void>;
};

export function createDatabase(connectionString: string, options: PoolOptions = {}): Database {
  const pool = createPool(connectionString, options);
  return {
    pool,
    withTenant: (tenantId, fn) => withTenantOn(pool, tenantId, fn),
    end: () => pool.end(),
  };
}
