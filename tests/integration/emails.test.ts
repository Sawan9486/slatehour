// Emails written with a booking, as the app role: the confirmation (with appointment.ics) and
// the business's notice land in email_log in the booking's transaction; the stored ICS is what
// was built; another tenant can't see them; and email_log only takes the six booking kinds, so
// a sign-in (magic link) email can never be stored there.
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import { emailLog, tenants } from "@/lib/db/schema";
import { OUTBOX_COPY_TOKEN, writeBookedEmails } from "@/lib/email/booking-emails";
import { summarizeIcs, unfold } from "@/lib/ics/parse";
import { bookPublic } from "@/lib/public/book";
import { adminDb, appDb, createMiniTenant, openAllHours, pgCode, type MiniTenant } from "./helpers";

const PEPPER = "test-pepper-emails-0123456789abcdef0123456789";
let admin: Database;
let app: Database;
let t: MiniTenant;
let other: MiniTenant;

beforeAll(async () => {
  admin = adminDb();
  app = appDb();
  const suffix = randomUUID().slice(0, 8);
  t = await createMiniTenant(admin, `mail-${suffix}`);
  other = await createMiniTenant(admin, `mail-other-${suffix}`);
  await openAllHours(admin, t);
  await admin.withTenant(t.id, (tx) =>
    tx.update(tenants).set({ email: "desk@mail-test.example.com" }).where(eq(tenants.id, t.id)),
  );
});
afterAll(async () => {
  for (const id of [t.id, other.id]) {
    await admin.withTenant(id, (tx) => tx.delete(tenants).where(eq(tenants.id, id)));
  }
  await app.end();
  await admin.end();
});

async function bookWithEmails(note: string | null = null) {
  const start = new Date("2026-11-03T16:00:00Z");
  const now = new Date("2026-11-01T12:00:00Z");
  return app.withTenant(t.id, async (tx) => {
    const booked = await bookPublic(tx, {
      tenantId: t.id,
      slot: {
        serviceId: t.serviceIds.deposit,
        staffId: "any",
        start,
        tz: undefined,
      },
      details: {
        firstName: "Lena",
        lastName: "Ortiz",
        email: `lena-${randomUUID().slice(0, 6)}@example.com`,
        phone: null,
        note,
      },
      now,
      pepper: PEPPER,
    });
    if (!booked.ok) throw new Error(booked.code);
    const written = await writeBookedEmails(tx, t.id, booked.bookingId, {
      appUrl: "http://localhost:3200",
      config: { mode: "outbox" },
      now,
    });
    return { ...booked, written };
  });
}

it("writes the confirmation with its ICS and the business's notice, in outbox mode", async () => {
  const r = await bookWithEmails(`<script>alert(1)</script>`);
  const rows = await app.withTenant(t.id, (tx) =>
    tx.select().from(emailLog).where(eq(emailLog.bookingId, r.bookingId)),
  );
  const byKind = Object.fromEntries(rows.map((e) => [e.kind, e]));
  expect(Object.keys(byKind).sort()).toEqual(["confirmed", "new_booking"]);
  expect(rows.every((e) => e.delivery === "outbox" && e.resendId === null)).toBe(true);

  const confirmed = byKind.confirmed!;
  expect(confirmed.toName).toBe("Lena Ortiz");
  expect(confirmed.fromName).toMatch(/ via Slatehour$/);
  expect(confirmed.ics).toBe(r.written[0]!.email.ics);
  expect(summarizeIcs(confirmed.ics!)).toMatchObject({
    method: "REQUEST",
    uid: `${r.bookingId}@slatehour`,
    sequence: 0,
    start: new Date("2026-11-03T16:00:00Z"),
  });
  // Tokens are stored only as hashes: stored copies carry the stand-in path, never the token
  // (checked in every column, and in the ICS with its folded lines joined).
  expect(confirmed.textBody).toContain(`http://localhost:3200/b/${t.slug}/m/${OUTBOX_COPY_TOKEN}`);
  for (const e of rows) {
    const stored = [e.subject, e.html, e.textBody, e.ics ?? "", unfold(e.ics ?? "").join("")];
    expect(stored.some((v) => v.includes(r.token))).toBe(false);
  }

  const notice = byKind.new_booking!;
  expect(notice.toEmail).toBe("desk@mail-test.example.com");
  expect(notice.ics).toBeNull();
  expect(notice.html).not.toContain("<script>");
  expect(notice.textBody).toContain("Note: <script>alert(1)</script>");
  // No manage link at all in the business's notice.
  expect(notice.textBody).not.toContain("/m/");
});

it("another tenant sees none of these emails", async () => {
  const r = await bookWithEmails();
  const seen = await app.withTenant(other.id, (tx) =>
    tx.select({ id: emailLog.id }).from(emailLog).where(eq(emailLog.bookingId, r.bookingId)),
  );
  expect(seen).toEqual([]);
  const { rows } = await app.withTenant(other.id, (tx) =>
    tx.execute<{ n: number }>(
      sql`select count(*)::int as n from email_log where tenant_id = ${t.id}`,
    ),
  );
  expect(rows[0]!.n).toBe(0);
});

it("email_log refuses any kind but the six booking emails (no magic-link emails)", async () => {
  const attempt = app.withTenant(t.id, (tx) =>
    tx.insert(emailLog).values({
      tenantId: t.id,
      kind: "magic_link" as never,
      fromName: "Slatehour",
      toEmail: "someone@example.com",
      toName: "Someone",
      subject: "Sign in",
      html: "<p>x</p>",
      textBody: "x",
    }),
  );
  expect(pgCode(await attempt.catch((e: unknown) => e))).toBe("23514");
});
