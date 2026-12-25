// Child process for pool-errors.test.ts. Holds a pooled connection (idle, or checked out inside
// withTenant), prints its backend pid, waits for "go" on stdin (the parent kills that backend in
// between), then queries again and prints "alive". If the pool or client has no error listener,
// Node exits on the dropped connection before printing it.
import { createInterface } from "node:readline";
import { createDatabase } from "../../../src/lib/db/client.ts";
import { sql } from "drizzle-orm";

const mode = process.argv[2];
const url = process.env.DATABASE_URL!;
const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const waitForGo = async () => void (await lines.next());
const tenant = "00000000-0000-4000-8000-000000000000";

if (mode === "idle") {
  const db = createDatabase(url, { max: 1 });
  const { rows } = await db.pool.query<{ pid: number }>("select pg_backend_pid() as pid");
  console.log(`pid ${rows[0]!.pid}`);
  await waitForGo();
  await new Promise((r) => setTimeout(r, 300));
  await db.pool.query("select 1");
  console.log("alive");
  await db.end();
} else if (mode === "checked-out") {
  const db = createDatabase(url, { max: 1 });
  try {
    await db.withTenant(tenant, async (tx) => {
      const r = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
      console.log(`pid ${r.rows[0]!.pid}`);
      await waitForGo();
      await new Promise((res) => setTimeout(res, 300));
      await tx.execute(sql`select 1`);
    });
  } catch {
    console.log("query failed as expected");
  }
  await db.pool.query("select 1");
  console.log("alive");
  await db.end();
}
process.exit(0);
