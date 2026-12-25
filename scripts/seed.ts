// pnpm seed [--today=YYYY-MM-DD] [--allow-remote]
// Recreates the two demo tenants (DEMO_DATA.md sections 2 to 4) as the owner role. Locally:
//   pnpm with-owner-db pnpm seed --today=2026-05-12
// --today defaults to today's date in Austin; that default is the seed's only use of the clock.
// When OWNER_INBOX is set, that address becomes a verified owner of Juniper Row (owner-inbox.ts).
import { DateTime } from "luxon";
import { createDatabase } from "../src/lib/db/client.ts";
import { OwnerInboxError, parseOwnerInbox } from "../src/lib/seed/owner-inbox.ts";
import { seedDemoTenants } from "../src/lib/seed/run.ts";
import { assertSeedTarget, parseSeedDate, SeedTargetError } from "../src/lib/seed/target.ts";
import { databaseName, requireUrl } from "./script-env.ts";

const args = process.argv.slice(2);
const flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const unknown = args.filter((a) => !/^--(today=.+|allow-remote)$/.test(a));
if (unknown.length > 0) {
  console.error(`Unknown option: ${unknown.join(" ")}. Use --today=YYYY-MM-DD and --allow-remote.`);
  process.exit(2);
}

const adminUrl = requireUrl("DATABASE_ADMIN_URL");
let today: string;
let ownerInbox: string | null;
try {
  assertSeedTarget(adminUrl, args.includes("--allow-remote"));
  today = parseSeedDate(flag("today") ?? DateTime.now().setZone("America/Chicago").toISODate()!);
  ownerInbox = parseOwnerInbox(process.env.OWNER_INBOX);
} catch (e) {
  const known = e instanceof SeedTargetError || e instanceof OwnerInboxError;
  console.error(known ? e.message : "Could not start the seed.");
  process.exit(1);
}

const db = createDatabase(adminUrl, { max: 1 });
try {
  const started = Date.now();
  const seeded = await seedDemoTenants(db, today, {
    ownerInbox,
    appUrl: process.env.NEXT_PUBLIC_APP_URL,
  });
  for (const rows of seeded) {
    console.log(
      `${rows.tenant.slug}: ${rows.staff.length} staff, ${rows.services.length} services, ` +
        `${rows.clients.length} clients, ${rows.bookings.length} bookings, ` +
        `${rows.events.length} booking events, ${rows.timeOff.length} time off`,
    );
  }
  const { rows } = await db.pool.query<{ size: string }>(
    "select pg_size_pretty(pg_database_size(current_database())) as size",
  );
  console.log(
    `Seeded ${databaseName(adminUrl)} for ${today} in ${Date.now() - started} ms. Database size: ${rows[0]!.size}.`,
  );
  console.log(
    ownerInbox
      ? "Owner-inbox account: an owner of juniper-row."
      : "No OWNER_INBOX set: no owner-inbox account.",
  );
} finally {
  await db.end();
}
