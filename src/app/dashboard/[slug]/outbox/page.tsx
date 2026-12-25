import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { orSkeleton } from "@/components/dashboard/or-skeleton";
import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { EmailView } from "@/components/outbox/email-view";
import { JobLine } from "@/components/outbox/job-line";
import { Ledger } from "@/components/outbox/ledger";
import { OutboxFilters } from "@/components/outbox/outbox-filters";
import type { EmailKind } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { AccessError } from "@/lib/auth/require-role";
import { withAccess } from "@/lib/auth/server";
import type { Access } from "@/lib/auth/require-role";
import { dashboardAccess } from "@/lib/dashboard/access";
import { tenants } from "@/lib/db/schema";
import { outboxScope } from "@/lib/outbox/access";
import { ago, runDetail, isLate } from "@/lib/outbox/format";
import { lastJobRuns, outboxEmail, outboxPage, parseKind } from "@/lib/outbox/queries";

export const metadata: Metadata = { title: "Outbox", robots: { index: false } };

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const JOB_NAMES = {
  reminders: "Reminders",
  "expire-holds": "Expire holds",
  "reset-demo": "Reset demo",
};
const RESTART_HELP =
  "https://docs.github.com/en/actions/managing-workflow-runs-and-deployments/managing-workflow-runs/disabling-and-enabling-a-workflow";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

// The demo outbox (PRD F31.1, DESIGN.md section 7): the ledger on the left, the chosen email on
// its desk on the right. On a phone the ledger is the page, and a chosen email replaces it.
export default async function OutboxPage({ params: routeParams, searchParams }: Props) {
  await connection();
  const { slug } = await routeParams;
  const base = `/dashboard/${slug}/outbox`;
  const membership = await dashboardAccess(slug, base);

  const params = await searchParams;
  // A chosen email that isn't there is a 404, which has to be known before anything is sent.
  if (one(params.email)) return OutboxContent({ membership, base, params });
  return orSkeleton(
    OutboxContent({ membership, base, params }),
    <PageSkeleton title="Outbox" label="Loading emails" shape="ledger" />,
  );
}

async function OutboxContent({
  membership,
  base,
  params,
}: {
  membership: Access;
  base: string;
  params: Record<string, string | string[] | undefined>;
}) {
  const kind = parseKind(one(params.kind));
  const q = one(params.q)?.trim() || undefined;
  const page = Number(one(params.page) ?? "1") || 1;
  const chosen = one(params.email);
  const chosenId = chosen && UUID.test(chosen) ? chosen : undefined;
  const now = new Date();

  let data;
  try {
    data = await withAccess(membership.tenantId, "staff", async (tx, access) => {
      const scope = outboxScope(access);
      const [tenant] = await tx
        .select({ timezone: tenants.timezone, slug: tenants.slug })
        .from(tenants)
        .where(eq(tenants.id, access.tenantId));
      const list = await outboxPage(tx, { kind, q, page, ...scope });
      const openId = chosenId ?? list.rows[0]?.id;
      const email = openId ? await outboxEmail(tx, openId, scope) : null;
      return { tenant: tenant!, list, email, jobs: await lastJobRuns(tx), access };
    });
  } catch (error) {
    if (error instanceof AccessError && error.code === "SIGNED_OUT") {
      redirect(`/signin?next=${encodeURIComponent(base)}`);
    }
    if (error instanceof AccessError) notFound();
    throw error;
  }
  if (chosenId && !data.email) notFound();

  const { tenant, list, email, jobs } = data;
  const zone = tenant.timezone;
  const href = (o: { kind?: EmailKind; q?: string; page?: number; email?: string }) => {
    const p = new URLSearchParams();
    if (o.kind) p.set("kind", o.kind);
    if (o.q) p.set("q", o.q);
    if (o.page && o.page > 1) p.set("page", String(o.page));
    if (o.email) p.set("email", o.email);
    const s = p.toString();
    return `${base}${s ? `?${s}` : ""}`;
  };
  const here = { kind, q, page: list.page };
  // On a phone an email opens only when chosen; on wider screens the newest is open anyway.
  const phoneShowsEmail = Boolean(chosenId);

  return (
    <main id="main" className="flex w-full flex-col gap-6 px-4 py-8 md:px-8">
      {/* With an email open on a phone the heading is still there for a screen reader. */}
      <div className={`flex flex-col gap-2 ${phoneShowsEmail ? "max-md:sr-only" : ""}`}>
        <h1 className="font-display text-xl">Outbox</h1>
        <p className={`text-ink-muted ${phoneShowsEmail ? "max-md:hidden" : ""}`}>
          Every email Slatehour would have sent. There&apos;s no domain on this demo, so nothing
          leaves the app.
        </p>
      </div>

      {list.total === 0 && !kind && !q ? (
        <EmptyState
          title="No emails yet."
          action={
            <a href={`/b/${tenant.slug}`} className="text-accent underline underline-offset-4">
              Open the booking page
            </a>
          }
        >
          Book an appointment and the confirmation will appear here.
        </EmptyState>
      ) : (
        <div className="grid gap-8 md:grid-cols-[300px_1fr] lg:grid-cols-[360px_1fr]">
          <div
            className={
              phoneShowsEmail ? "hidden min-w-0 md:flex md:flex-col" : "flex min-w-0 flex-col"
            }
          >
            <OutboxFilters kind={kind} q={q} hrefFor={(k) => href({ kind: k, q })} />
            <p className="num mt-4 text-sm text-ink-muted" role="status">
              {list.total === 1 ? "1 email" : `${list.total} emails`}
              {list.pages > 1 ? `, page ${list.page} of ${list.pages}` : ""}
            </p>
            {list.rows.length === 0 ? (
              <p className="mt-4">No emails match.</p>
            ) : (
              <>
                <h2 className="sr-only">Emails, newest first</h2>
                <Ledger
                  rows={list.rows}
                  zone={zone}
                  selectedId={email?.id}
                  hrefFor={(id) => href({ ...here, email: id })}
                  label="Outbox"
                />
              </>
            )}
            {list.pages > 1 ? (
              <nav aria-label="Pages" className="mt-4 flex justify-between text-sm">
                {list.page > 1 ? (
                  <a
                    href={href({ ...here, page: list.page - 1 })}
                    className="inline-flex min-h-12 items-center underline underline-offset-4"
                  >
                    Newer
                  </a>
                ) : (
                  <span />
                )}
                {list.page < list.pages ? (
                  <a
                    href={href({ ...here, page: list.page + 1 })}
                    className="inline-flex min-h-12 items-center underline underline-offset-4"
                  >
                    Older
                  </a>
                ) : null}
              </nav>
            ) : null}
            <div className="mt-6 flex flex-col gap-1 border-t border-rule pt-3">
              {jobs.map((j) =>
                j.last === null ? (
                  <JobLine key={j.job} job={JOB_NAMES[j.job]} state="never" />
                ) : isLate(j.job, j.last.startedAt, now) ? (
                  <JobLine
                    key={j.job}
                    job={JOB_NAMES[j.job]}
                    state="late"
                    ranAgo={ago(j.last.startedAt, now)}
                    helpHref={RESTART_HELP}
                  />
                ) : (
                  <JobLine
                    key={j.job}
                    job={JOB_NAMES[j.job]}
                    state="recent"
                    ranAgo={ago(j.last.startedAt, now)}
                    detail={runDetail(j.job, j.last)}
                  />
                ),
              )}
            </div>
          </div>
          {email ? (
            <div
              className={
                phoneShowsEmail
                  ? "flex min-w-0 flex-col gap-4"
                  : "hidden min-w-0 md:flex md:flex-col md:gap-4"
              }
            >
              <a
                href={href(here)}
                className="inline-flex min-h-12 items-center self-start text-sm underline underline-offset-4 md:hidden"
              >
                Back to outbox
              </a>
              <EmailView email={email} zone={zone} icsHref={`/api/outbox/${email.id}/ics`} />
            </div>
          ) : null}
        </div>
      )}
    </main>
  );
}
