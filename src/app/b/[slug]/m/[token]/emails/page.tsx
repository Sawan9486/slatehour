import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { InvalidLinkPage } from "@/components/booking/invalid-link";
import { TenantHeader } from "@/components/booking/tenant-header";
import { EmailView } from "@/components/outbox/email-view";
import { Ledger } from "@/components/outbox/ledger";
import { withTenant } from "@/lib/db";
import { bookingEmails, CLIENT_KINDS, outboxEmail } from "@/lib/outbox/queries";
import { loadManage } from "@/lib/public/manage";
import { getTenantBySlug } from "@/lib/tenancy/resolve-tenant";
import { Keep } from "@/components/ui/keep";

type Props = {
  params: Promise<{ slug: string; token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export const metadata: Metadata = {
  title: "Emails for this booking",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

const emailId = z.uuid();

// The booking's own emails (PRD F31.2): needs its manage token, shows that booking only, and
// leaves out the business's notice. The newest email is open unless another is chosen.
export default async function BookingEmailsPage({ params, searchParams }: Props) {
  const { slug, token } = await params;
  const tenant = await getTenantBySlug(slug);
  if (!tenant) notFound();
  const now = new Date();
  const manage = await loadManage(tenant.id, token, now);
  const header = (
    <TenantHeader
      slug={tenant.slug}
      name={tenant.name}
      address={tenant.address}
      logoUrl={tenant.logoUrl}
      variant="flow"
    />
  );
  if (!manage) {
    return (
      <>
        {header}
        <InvalidLinkPage slug={tenant.slug} name={tenant.name} phone={tenant.phone} />
      </>
    );
  }
  const base = `/b/${tenant.slug}/m/${token}`;
  const asked = emailId.safeParse((await searchParams).email);
  const { rows, email } = await withTenant(tenant.id, async (tx) => {
    const rows = await bookingEmails(tx, manage.booking.id);
    const id = asked.success && rows.some((r) => r.id === asked.data) ? asked.data : rows[0]?.id;
    const email = id
      ? await outboxEmail(tx, id, { bookingId: manage.booking.id, kinds: CLIENT_KINDS })
      : null;
    return { rows, email };
  });

  return (
    <>
      {header}
      <main className="mx-auto flex w-full max-w-flow flex-col gap-6 px-4 py-8 md:py-12">
        <div className="flex flex-col gap-3">
          <h1 className="font-display text-2xl">
            Emails for <Keep>this booking</Keep>
          </h1>
          <p>
            Each email as it would arrive. There&apos;s no domain on this demo, so nothing was sent.
          </p>
          <a
            href={base}
            className="inline-flex min-h-12 items-center self-start text-sm text-accent underline underline-offset-4 hover:text-accent-deep"
          >
            Back to your appointment
          </a>
        </div>
        {rows.length === 0 ? (
          <p>No emails for this booking yet.</p>
        ) : (
          <>
            <h2 className="sr-only">Emails, newest first</h2>
            <Ledger
              rows={rows}
              zone={manage.timezone}
              selectedId={email?.id}
              hrefFor={(id) => `${base}/emails?email=${id}`}
              label="Emails for this booking"
            />
          </>
        )}
        {email ? (
          <EmailView
            email={email}
            zone={manage.timezone}
            icsHref={`${base}/emails/${email.id}/ics`}
          />
        ) : null}
      </main>
    </>
  );
}
