// PRD F21: against real Postgres as the app role: the same answer and the same work
// before it, whether or not the address has bookings; the limits; and an email that lists this
// business's upcoming bookings only, with no private link in the stored copy.
import { randomUUID } from "node:crypto";
import { desc, eq, like } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import { bookings, emailLog, rateLimits, tenants } from "@/lib/db/schema";
import { OUTBOX_COPY_TOKEN } from "@/lib/email/booking-emails";
import { bookingEmails } from "@/lib/outbox/queries";
import { askForLinks, FIND_BY_EMAIL, FIND_BY_IP, type FindDeps } from "@/lib/public/find-booking";
import { adminDb, appDb, createMiniTenant, insertBooking, type MiniTenant } from "./helpers";

const NOW = new Date("2026-05-20T12:00:00Z");
let admin: Database;
let app: Database;
let a: MiniTenant;
let b: MiniTenant;
let queries: string[] = [];

/** Notes every statement sent through the app's transactions, without its values. */
function counted(): FindDeps["withTenant"] {
  return (tenantId, fn) =>
    app.withTenant(tenantId, (tx) => {
      const session = (tx as unknown as { session: { prepareQuery: (...a: unknown[]) => unknown } })
        .session;
      const real = session.prepareQuery.bind(session);
      session.prepareQuery = (...args: unknown[]) => {
        queries.push((args[0] as { sql: string }).sql);
        return real(...args);
      };
      return fn(tx);
    });
}
const deps = (): FindDeps => ({
  withTenant: counted(),
  email: { appUrl: "http://localhost:3200", config: { mode: "outbox" } },
  deliver: async () => undefined,
});
let ip = 0;
const ask = (email: unknown, t = a, from: string | null = `192.0.2.${(ip += 1)}`, now = NOW) =>
  askForLinks(deps(), { tenantId: t.id, email, ip: from, now });
const emails = (t: MiniTenant) =>
  admin.withTenant(t.id, (tx) =>
    tx
      .select()
      .from(emailLog)
      .where(eq(emailLog.kind, "manage_links"))
      .orderBy(desc(emailLog.createdAt)),
  );

beforeAll(() => {
  admin = adminDb();
  app = appDb(3);
});
beforeEach(async () => {
  a = await createMiniTenant(admin, `find-a-${randomUUID().slice(0, 8)}`);
  b = await createMiniTenant(admin, `find-b-${randomUUID().slice(0, 8)}`);
  queries = [];
});
afterEach(async () => {
  for (const t of [a, b]) {
    await admin.withTenant(t.id, (tx) => tx.delete(tenants).where(eq(tenants.id, t.id)));
  }
  await app.pool.query("delete from rate_limits where key like 'find%'");
});
afterAll(async () => {
  await app.end();
  await admin.end();
});

const known = () => `one@${a.slug}.example.com`;

describe("the answer", () => {
  it("is the same, after the same statements, with and without bookings", async () => {
    const seen: { answer: string; work: boolean; before: string[] }[] = [];
    for (const email of [known(), "nobody@example.com", `one@${b.slug}.example.com`]) {
      queries = [];
      const r = await ask(email);
      seen.push({ answer: r.answer, work: r.after !== undefined, before: [...queries] });
    }
    expect(seen[0]).toMatchObject({ answer: "sent", work: true });
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
    // Nothing about clients or bookings is read before the answer.
    expect(seen[0]!.before.length).toBeGreaterThan(0);
    for (const q of seen[0]!.before) expect(q).toMatch(/"rate_limits"/);
  });

  it.each([undefined, "", "lena", "a@b", `${"x".repeat(250)}@example.com`, new Date()])(
    "asks again for %s, before any limit is counted",
    async (bad) => {
      expect(await ask(bad)).toEqual({ answer: "invalid" });
      expect(queries).toEqual([]);
    },
  );
});

describe("the email", () => {
  it("lists upcoming bookings of this business, soonest first, however the address is typed", async () => {
    await admin.withTenant(a.id, async (tx) => {
      const more = (start: string, status?: "canceled" | "completed", staff: 0 | 1 = 0) =>
        insertBooking(tx, {
          tenantId: a.id,
          staffId: a.staffIds[staff],
          serviceId: a.serviceIds.plain,
          clientId: a.clientIds[0],
          start: new Date(start),
          status,
        });
      await more("2026-05-28T15:00:00Z");
      await more("2026-05-29T15:00:00Z", "canceled");
      await more("2026-05-01T15:00:00Z", "completed");
    });
    const r = await ask(`  ${known().toUpperCase()} `);
    expect(await emails(a)).toEqual([]);
    await r.after!();
    const [email, ...rest] = await emails(a);
    expect(rest).toEqual([]);
    expect(email).toMatchObject({ toEmail: known(), bookingId: null, ics: null });
    const days = [
      ...email!.textBody.matchAll(/(Thursday, May 28|Friday, May 29|Tuesday, June 2|May 1\b)/g),
    ];
    expect(days.map((d) => d[1])).toEqual(["Thursday, May 28", "Tuesday, June 2"]);
    // Tokens are stored only as hashes: the copy's links are the stand-in.
    const links = [...email!.html.matchAll(/\/m\/([\w-]+)/g)].map((m) => m[1]);
    expect(links.length).toBeGreaterThan(0);
    expect(new Set(links)).toEqual(new Set([OUTBOX_COPY_TOKEN]));
    expect(await emails(b)).toEqual([]);
  });

  it("isn't written for an address without bookings here, and never shows on a public page", async () => {
    for (const email of ["nobody@example.com", `one@${b.slug}.example.com`]) {
      await (
        await ask(email)
      ).after!();
    }
    expect(await emails(a)).toEqual([]);
    await (
      await ask(known())
    ).after!();
    expect(await emails(a)).toHaveLength(1);
    const shown = await app.withTenant(a.id, (tx) => bookingEmails(tx, a.bookingId));
    expect(shown).toEqual([]);
  });

  it("leaves the client's own link working", async () => {
    const hash = () =>
      admin.withTenant(a.id, (tx) =>
        tx
          .select({ h: bookings.manageTokenHash })
          .from(bookings)
          .where(eq(bookings.id, a.bookingId)),
      );
    const before = await hash();
    await (
      await ask(known())
    ).after!();
    expect(await hash()).toEqual(before);
  });
});

describe("the limits", () => {
  it.each([
    ["with bookings", () => known()],
    ["without", () => "nobody@example.com"],
  ])("3 an hour for one address %s", async (_name, email) => {
    const answers = [];
    for (let i = 0; i < 5; i += 1) answers.push((await ask(email())).answer);
    expect(answers).toEqual(["sent", "sent", "sent", "limited", "limited"]);
    // Another business counts for itself, and the next hour starts again.
    expect((await ask(email(), b)).answer).toBe("sent");
    const later = new Date(NOW.getTime() + FIND_BY_EMAIL.windowMs);
    expect((await ask(email(), a, "192.0.2.250", later)).answer).toBe("sent");
  });

  it("20 an hour for one visitor, whatever they type", async () => {
    for (let i = 0; i < FIND_BY_IP.max; i += 1) {
      expect((await ask(`p${i}@example.com`, a, "198.51.100.9")).answer).toBe("sent");
    }
    expect((await ask(known(), a, "198.51.100.9")).answer).toBe("limited");
    expect((await ask(known(), a, "198.51.100.10")).answer).toBe("sent");
  });

  it("stores no address, only a hash", async () => {
    await ask(known());
    const rows = await app.withTenant(a.id, (tx) =>
      tx.select().from(rateLimits).where(like(rateLimits.key, "find%")),
    );
    expect(rows).toHaveLength(2);
    expect(JSON.stringify(rows)).not.toMatch(/example\.com|192\.0\.2/);
  });
});
