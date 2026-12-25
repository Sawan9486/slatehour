// PRD F11.3 to F11.6: the reminders job against real Postgres as the app role.
// What is due, one email from two overlapping runs, catching up after a skipped run, batches of
// 50, each business apart, and the job_runs row.
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import { finishJobRun, startJobRun } from "@/lib/db/job-runs";
import { bookings, emailLog, tenants } from "@/lib/db/schema";
import { runJob, type EveryTenant, type JobLog } from "@/lib/jobs/run-job";
import { sendReminders, type ReminderDeps } from "@/lib/jobs/reminders";
import { adminDb, appDb, createMiniTenant, insertBooking, type MiniTenant } from "./helpers";

const NOW = new Date("2026-09-10T12:17:00Z");
const HOUR = 3_600_000;
const inHours = (h: number) => new Date(NOW.getTime() + h * HOUR);

let admin: Database;
let app: Database;
let a: MiniTenant;
let b: MiniTenant;

beforeAll(async () => {
  admin = adminDb();
  app = appDb(6);
});
beforeEach(async () => {
  a = await createMiniTenant(admin, `rem-a-${randomUUID().slice(0, 8)}`);
  b = await createMiniTenant(admin, `rem-b-${randomUUID().slice(0, 8)}`);
});
afterEach(async () => {
  for (const t of [a, b]) {
    await admin.withTenant(t.id, (tx) => tx.delete(tenants).where(eq(tenants.id, t.id)));
  }
});
afterAll(async () => {
  await app.end();
  await admin.end();
});

const only = (...ts: MiniTenant[]): EveryTenant => ({
  tenantIds: async () => ts.map((t) => t.id),
  withTenant: app.withTenant,
});
const deps = (over: Partial<ReminderDeps> = {}): ReminderDeps => ({
  db: only(a, b),
  email: { appUrl: "http://localhost:3200", config: { mode: "outbox" } },
  deliver: async () => undefined,
  ...over,
});

async function book(t: MiniTenant, start: Date, over: Partial<typeof bookings.$inferInsert> = {}) {
  const staff = over.staffId ?? t.staffIds[0];
  return admin.withTenant(t.id, async (tx) => {
    const id = await insertBooking(tx, {
      tenantId: t.id,
      staffId: staff,
      serviceId: t.serviceIds.plain,
      clientId: t.clientIds[0],
      start,
      status: over.status === "canceled" ? "canceled" : "confirmed",
    });
    await tx
      .update(bookings)
      .set({ createdAt: new Date(start.getTime() - 72 * HOUR), ...over })
      .where(eq(bookings.id, id));
    return id;
  });
}
const reminders = (t: MiniTenant) =>
  admin.withTenant(t.id, (tx) =>
    tx
      .select({ bookingId: emailLog.bookingId, to: emailLog.toEmail })
      .from(emailLog)
      .where(and(eq(emailLog.tenantId, t.id), eq(emailLog.kind, "reminder"))),
  );
const ids = async (t: MiniTenant) => (await reminders(t)).map((r) => r.bookingId).sort();

describe("what is due", () => {
  it("takes confirmed bookings in the next 24 hours, made more than a day ahead, once", async () => {
    const due = await book(a, inHours(3));
    const edge = await book(a, inHours(24));
    await book(a, inHours(25));
    await book(a, inHours(-1));
    await book(a, inHours(6), { status: "canceled" });
    await book(a, inHours(9), { createdAt: inHours(-14) }); // 23 hours ahead
    await book(a, inHours(12), { reminderSentAt: inHours(-2) });
    const theirs = await book(b, inHours(5));

    expect(await sendReminders(NOW, deps())).toEqual({ processed: 3, more: false });
    expect(await ids(a)).toEqual([due, edge].sort());
    expect(await ids(b)).toEqual([theirs]);
    expect(await sendReminders(NOW, deps())).toEqual({ processed: 0, more: false });
    expect(await ids(a)).toHaveLength(2);
  });

  it("sends none on Starter, which has no reminders", async () => {
    await admin.withTenant(a.id, (tx) =>
      tx.update(tenants).set({ plan: "starter" }).where(eq(tenants.id, a.id)),
    );
    await book(a, inHours(3));
    expect(await sendReminders(NOW, deps())).toEqual({ processed: 0, more: false });
  });

  it("reminds at the next run when a run was skipped", async () => {
    // Due from noon the day before; the runs of the next 20 hours never happened.
    const id = await book(a, inHours(4));
    expect((await sendReminders(NOW, deps())).processed).toBe(1);
    expect(await ids(a)).toEqual([id]);
  });
});

describe("overlapping and failing runs", () => {
  it("two runs at once send one email for each booking", async () => {
    for (let i = 0; i < 6; i += 1) await book(a, inHours(2 + 2 * i));
    const runs = await Promise.all([sendReminders(NOW, deps()), sendReminders(NOW, deps())]);
    expect(runs[0]!.processed + runs[1]!.processed).toBe(6);
    expect(await ids(a)).toHaveLength(6);
    expect(new Set(await ids(a)).size).toBe(6);
  });

  it("gives the claim back when the email can't be written, and the rest still go", async () => {
    const bad = await book(a, inHours(3));
    const good = await book(b, inHours(3));
    const broken = deps({
      db: {
        ...only(a, b),
        withTenant: (id, fn) =>
          app.withTenant(id, async (tx) => {
            const r = await fn(tx);
            // The claim and the email share the transaction: failing here undoes both.
            if (id === a.id && r && typeof r === "object" && "email" in r) throw new Error("x");
            return r;
          }),
      },
    });
    await expect(sendReminders(NOW, broken)).rejects.toMatchObject({ processed: 1 });
    expect(await ids(b)).toEqual([good]);
    expect(await ids(a)).toEqual([]);
    const [row] = await admin.withTenant(a.id, (tx) =>
      tx.select().from(bookings).where(eq(bookings.id, bad)),
    );
    expect(row!.reminderSentAt).toBeNull();
  });
});

describe("batches and job_runs", () => {
  it("stops at the batch size and says more is waiting", async () => {
    for (let i = 0; i < 4; i += 1) await book(a, inHours(2 + 2 * i));
    await book(b, inHours(3));
    const small = deps({ batch: 3 });
    expect(await sendReminders(NOW, small)).toEqual({ processed: 3, more: true });
    expect(await sendReminders(NOW, small)).toEqual({ processed: 2, more: false });
  });

  it("says more when the batch filled up exactly at the end of one business", async () => {
    await book(a, inHours(3));
    await book(b, inHours(3));
    expect(await sendReminders(NOW, deps({ batch: 1 }))).toEqual({ processed: 1, more: true });
  });

  it("writes a job_runs row for a good run and for a failed one, without details", async () => {
    const log: JobLog = {
      start: (job, at) => startJobRun(app.pool, job, at),
      finish: (id, r) => finishJobRun(app.pool, id, r),
    };
    const at = new Date("2031-01-01T00:00:00Z");
    const read = async () =>
      (
        await admin.pool.query(
          "select job, ok, processed, error, finished_at is not null as done from job_runs where started_at = $1",
          [at],
        )
      ).rows;
    try {
      const ok = await runJob(
        "reminders",
        async () => ({ processed: 3, more: true }),
        log,
        () => at,
      );
      expect(ok).toEqual({ ok: true, processed: 3, more: true });
      const boom = Object.assign(new Error("Key (email)=(lena@example.com) exists"), {
        code: "23505",
      });
      const bad = await runJob(
        "expire-holds",
        () => Promise.reject(boom),
        log,
        () => at,
      );
      expect(bad).toEqual({ ok: false });
      expect(await read()).toEqual([
        { job: "reminders", ok: true, processed: 3, error: null, done: true },
        { job: "expire-holds", ok: false, processed: 0, error: "Failed (23505).", done: true },
      ]);
    } finally {
      await admin.pool.query("delete from job_runs where started_at = $1", [at]);
    }
  });
});
