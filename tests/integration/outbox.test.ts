// The demo outbox against the seeded demo tenants, as the app role: each business sees only its
// own emails (and can't open the other's by ID), the client view of one booking shows that
// booking's client emails only, staff see only their own bookings' emails, the seed writes
// about 45 emails per business with no token in them, and search matches text literally.
import { eq, sql } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import { bookings, emailLog } from "@/lib/db/schema";
import { OUTBOX_COPY_TOKEN } from "@/lib/email/booking-emails";
import { summarizeIcs } from "@/lib/ics/parse";
import { bookingEmails, CLIENT_KINDS, outboxEmail, outboxPage } from "@/lib/outbox/queries";
import { seedDemoTenants } from "@/lib/seed/run";
import { tenantPublicBySlug } from "@/lib/db/lookup";
import { adminDb, appDb } from "./helpers";

let admin: Database;
let app: Database;
let juniper: string;
let stonecrop: string;

beforeAll(async () => {
  admin = adminDb();
  app = appDb();
  await seedDemoTenants(admin, "2026-05-12", { appUrl: "http://localhost:3200" });
  juniper = (await tenantPublicBySlug(app.pool, "juniper-row"))!.id;
  stonecrop = (await tenantPublicBySlug(app.pool, "stonecrop"))!.id;
}, 180_000);
afterAll(async () => {
  await app.end();
  await admin.end();
});

const all = (tenantId: string) => app.withTenant(tenantId, (tx) => tx.select().from(emailLog));

it("the seed writes about 45 emails per business, with stand-in links only", async () => {
  for (const id of [juniper, stonecrop]) {
    const rows = await all(id);
    expect(rows.length).toBeGreaterThanOrEqual(40);
    expect(rows.length).toBeLessThanOrEqual(55);
    expect(new Set(rows.map((r) => r.kind))).toEqual(
      new Set(["confirmed", "canceled", "reminder"]),
    );
    for (const r of rows) {
      expect(r.tenantId).toBe(id);
      expect(r.delivery).toBe("outbox");
      if (r.kind !== "canceled") expect(r.textBody).toContain(`/m/${OUTBOX_COPY_TOKEN}`);
      expect(r.textBody).not.toMatch(/\/m\/[A-Za-z0-9_-]{43}/);
    }
    // Canceled bookings were sent CANCEL with SEQUENCE 1, and the booking agrees.
    const canceled = rows.filter((r) => r.kind === "canceled");
    expect(canceled.length).toBeGreaterThan(0);
    for (const r of canceled) {
      expect(summarizeIcs(r.ics!)).toMatchObject({ method: "CANCEL", sequence: 1 });
      const [b] = await admin.withTenant(id, (tx) =>
        tx
          .select({ seq: bookings.icsSequence })
          .from(bookings)
          .where(eq(bookings.id, r.bookingId!)),
      );
      expect(b!.seq).toBe(1);
    }
  }
});

it("business A's emails never show for business B, by list or by ID", async () => {
  const juniperIds = new Set((await all(juniper)).map((r) => r.id));
  const page = await app.withTenant(stonecrop, (tx) => outboxPage(tx, { staffId: null }));
  expect(page.rows.length).toBe(25);
  expect(page.rows.some((r) => juniperIds.has(r.id))).toBe(false);
  const [one] = juniperIds;
  expect(
    await app.withTenant(stonecrop, (tx) => outboxEmail(tx, one!, { staffId: null })),
  ).toBeNull();
  expect(
    await app.withTenant(juniper, (tx) => outboxEmail(tx, one!, { staffId: null })),
  ).not.toBeNull();
  const { rows } = await app.withTenant(stonecrop, (tx) =>
    tx.execute<{ n: number }>(
      sql`select count(*)::int as n from email_log where tenant_id = ${juniper}`,
    ),
  );
  expect(rows[0]!.n).toBe(0);
});

it("the client view shows one booking's client emails only", async () => {
  const rows = await all(juniper);
  const canceled = rows.find((r) => r.kind === "canceled")!;
  const bookingId = canceled.bookingId!;
  await app.withTenant(juniper, async (tx) => {
    const mine = await bookingEmails(tx, bookingId);
    expect(mine.map((r) => r.kind).sort()).toEqual(
      rows
        .filter((r) => r.bookingId === bookingId)
        .map((r) => r.kind)
        .sort(),
    );
    expect(mine.every((r) => (CLIENT_KINDS as readonly string[]).includes(r.kind))).toBe(true);
    // Another booking's email can't be opened through this booking.
    const other = rows.find((r) => r.bookingId !== bookingId)!;
    expect(await outboxEmail(tx, other.id, { bookingId, kinds: CLIENT_KINDS })).toBeNull();
    const opened = await outboxEmail(tx, canceled.id, { bookingId, kinds: CLIENT_KINDS });
    expect(opened?.ics).toBe(canceled.ics);
    expect(opened?.previousSequence).toBe(0);
  });
  // The same booking under the other business finds nothing.
  expect(await app.withTenant(stonecrop, (tx) => bookingEmails(tx, bookingId))).toEqual([]);
});

it("the business's notice is never in the client view", async () => {
  const [email] = await all(juniper);
  const notice = await app.withTenant(juniper, async (tx) => {
    const [row] = await tx
      .insert(emailLog)
      .values({ ...email!, id: undefined, kind: "new_booking", ics: null })
      .returning({ id: emailLog.id });
    const seen = await bookingEmails(tx, email!.bookingId!);
    const opened = await outboxEmail(tx, row!.id, {
      bookingId: email!.bookingId!,
      kinds: CLIENT_KINDS,
    });
    await tx.execute(sql`select 1`);
    return { seen, opened, id: row!.id };
  });
  expect(notice.seen.some((r) => r.id === notice.id)).toBe(false);
  expect(notice.opened).toBeNull();
});

it("staff see only their own bookings' emails; filters and search work", async () => {
  const [someone] = await admin.withTenant(juniper, (tx) =>
    tx
      .select({ staffId: bookings.staffId })
      .from(emailLog)
      .innerJoin(bookings, eq(bookings.id, emailLog.bookingId))
      .limit(1),
  );
  await app.withTenant(juniper, async (tx) => {
    const everyone = await outboxPage(tx, { staffId: null });
    const mine = await outboxPage(tx, { staffId: someone!.staffId });
    expect(mine.total).toBeGreaterThan(0);
    expect(mine.total).toBeLessThan(everyone.total);
    const nobody = await outboxPage(tx, { staffId: "00000000-0000-0000-0000-000000000000" });
    expect(nobody.total).toBe(0);

    const reminders = await outboxPage(tx, { staffId: null, kind: "reminder" });
    expect(reminders.total).toBe(10);
    expect(reminders.rows.every((r) => r.kind === "reminder")).toBe(true);

    const first = everyone.rows[0]!;
    const byName = await outboxPage(tx, { staffId: null, q: first.toName.toUpperCase() });
    expect(byName.rows.some((r) => r.id === first.id)).toBe(true);
    expect((await outboxPage(tx, { staffId: null, q: "%" })).total).toBe(0);

    const last = await outboxPage(tx, { staffId: null, page: 99 });
    expect(last.page).toBe(last.pages);
  });
});
