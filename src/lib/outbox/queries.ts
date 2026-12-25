// Reads for the demo outbox (PRD F31). Every function takes a withTenant transaction, so row
// security keeps each business to its own emails; staff see only their own bookings' emails.

import { and, desc, eq, ilike, inArray, isNotNull, lt, or, sql, type SQL } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { bookings, emailLog, jobRuns } from "@/lib/db/schema";
import { EMAIL_KINDS, JOBS, type EmailDelivery, type EmailKind } from "@/lib/db/values";
import { summarizeIcs } from "@/lib/ics/parse";

export const OUTBOX_PAGE_SIZE = 25;

/** What a client sees about their own booking: not the business's notice, not link emails. */
export const CLIENT_KINDS = ["confirmed", "changed", "canceled", "reminder"] as const;

export type OutboxRowData = {
  id: string;
  kind: EmailKind;
  toName: string;
  subject: string;
  createdAt: Date;
  hasIcs: boolean;
};

export type OutboxEmailData = OutboxRowData & {
  bookingId: string | null;
  fromName: string;
  toEmail: string;
  html: string;
  textBody: string;
  ics: string | null;
  delivery: EmailDelivery;
  /** SEQUENCE of this booking's previous calendar attachment, to show "1 (was 0)". */
  previousSequence: number | null;
};

export type OutboxFilter = {
  kind?: EmailKind;
  /** Client name or email, as typed. */
  q?: string;
  page?: number;
  /** A staff member's own bookings only; null for owners. */
  staffId: string | null;
};

const rowColumns = {
  id: emailLog.id,
  kind: emailLog.kind,
  toName: emailLog.toName,
  subject: emailLog.subject,
  createdAt: emailLog.createdAt,
  hasIcs: sql<boolean>`${emailLog.ics} is not null`,
};

const asRow = (r: { kind: string } & Omit<OutboxRowData, "kind">): OutboxRowData => ({
  ...r,
  kind: r.kind as EmailKind,
});

/** `%` and `_` typed into the search mean themselves. */
export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

function staffScope(staffId: string | null): SQL | undefined {
  if (staffId === null) return undefined;
  return inArray(
    emailLog.bookingId,
    sql`(select ${bookings.id} from ${bookings} where ${bookings.staffId} = ${staffId})`,
  );
}

export function parseKind(value: unknown): EmailKind | undefined {
  return EMAIL_KINDS.find((k) => k === value);
}

/** One page of the tenant's outbox, newest first, and how many match. */
export async function outboxPage(
  tx: Tx,
  filter: OutboxFilter,
): Promise<{ rows: OutboxRowData[]; total: number; page: number; pages: number }> {
  const q = filter.q?.trim().slice(0, 100);
  const where = and(
    filter.kind ? eq(emailLog.kind, filter.kind) : undefined,
    q
      ? or(ilike(emailLog.toName, likePattern(q)), ilike(emailLog.toEmail, likePattern(q)))
      : undefined,
    staffScope(filter.staffId),
  );
  const [count] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(emailLog)
    .where(where);
  const total = count?.n ?? 0;
  const pages = Math.max(1, Math.ceil(total / OUTBOX_PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.trunc(filter.page ?? 1)), pages);
  const rows = await tx
    .select(rowColumns)
    .from(emailLog)
    .where(where)
    .orderBy(desc(emailLog.createdAt), desc(emailLog.id))
    .limit(OUTBOX_PAGE_SIZE)
    .offset((page - 1) * OUTBOX_PAGE_SIZE);
  return { rows: rows.map(asRow), total, page, pages };
}

/** One email in full; null if it isn't this tenant's (or, for staff, not their booking's). */
export async function outboxEmail(
  tx: Tx,
  id: string,
  scope: { staffId: string | null } | { bookingId: string; kinds: readonly EmailKind[] },
): Promise<OutboxEmailData | null> {
  const where =
    "bookingId" in scope
      ? and(
          eq(emailLog.id, id),
          eq(emailLog.bookingId, scope.bookingId),
          inArray(emailLog.kind, [...scope.kinds]),
        )
      : and(eq(emailLog.id, id), staffScope(scope.staffId));
  const [row] = await tx
    .select({
      ...rowColumns,
      bookingId: emailLog.bookingId,
      fromName: emailLog.fromName,
      toEmail: emailLog.toEmail,
      html: emailLog.html,
      textBody: emailLog.textBody,
      ics: emailLog.ics,
      delivery: emailLog.delivery,
    })
    .from(emailLog)
    .where(where);
  if (!row) return null;
  return {
    ...asRow(row),
    bookingId: row.bookingId,
    fromName: row.fromName,
    toEmail: row.toEmail,
    html: row.html,
    textBody: row.textBody,
    ics: row.ics,
    delivery: row.delivery as EmailDelivery,
    previousSequence: row.ics ? await previousSequence(tx, row) : null,
  };
}

async function previousSequence(
  tx: Tx,
  email: { id: string; bookingId: string | null; createdAt: Date },
): Promise<number | null> {
  if (!email.bookingId) return null;
  const [before] = await tx
    .select({ ics: emailLog.ics })
    .from(emailLog)
    .where(
      and(
        eq(emailLog.bookingId, email.bookingId),
        isNotNull(emailLog.ics),
        or(
          lt(emailLog.createdAt, email.createdAt),
          and(eq(emailLog.createdAt, email.createdAt), lt(emailLog.id, email.id)),
        ),
      ),
    )
    .orderBy(desc(emailLog.createdAt), desc(emailLog.id))
    .limit(1);
  return before?.ics ? summarizeIcs(before.ics).sequence : null;
}

/** The emails a client may see for their one booking (client view), newest first. */
export async function bookingEmails(tx: Tx, bookingId: string): Promise<OutboxRowData[]> {
  const rows = await tx
    .select(rowColumns)
    .from(emailLog)
    .where(and(eq(emailLog.bookingId, bookingId), inArray(emailLog.kind, [...CLIENT_KINDS])))
    .orderBy(desc(emailLog.createdAt), desc(emailLog.id));
  return rows.map(asRow);
}

export type JobRunData = {
  job: (typeof JOBS)[number];
  last: { startedAt: Date; ok: boolean | null; processed: number } | null;
};

/** The last run of each scheduled job (job_runs is not per tenant). */
export async function lastJobRuns(tx: Tx): Promise<JobRunData[]> {
  return Promise.all(
    JOBS.map(async (job) => {
      const [last] = await tx
        .select({ startedAt: jobRuns.startedAt, ok: jobRuns.ok, processed: jobRuns.processed })
        .from(jobRuns)
        .where(eq(jobRuns.job, job))
        .orderBy(desc(jobRuns.startedAt))
        .limit(1);
      return { job, last: last ?? null };
    }),
  );
}
