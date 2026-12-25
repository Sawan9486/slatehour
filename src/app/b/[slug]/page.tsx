import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BookingPaused } from "@/components/booking/booking-paused";
import { Cover } from "@/components/booking/cover";
import { HoursTable } from "@/components/booking/hours-table";
import { PolicyCard } from "@/components/booking/policy-card";
import { Practitioners } from "@/components/booking/practitioners";
import { ServiceRow } from "@/components/booking/service-row";
import { TenantHeader } from "@/components/booking/tenant-header";
import { VisitDetails } from "@/components/booking/visit-details";
import { VisitTypes } from "@/components/booking/visit-types";
import { cn } from "@/lib/cn";
import { withTenant } from "@/lib/db";
import { formatUsPhone } from "@/lib/phone";
import { openingHours } from "@/lib/public/hours";
import { byCategory, loadBookingHome, type BookingHome } from "@/lib/public/home";
import { tenantCopy, type TenantCopy } from "@/lib/tenancy/copy";
import { getTenantBySlug, type ResolvedTenant } from "@/lib/tenancy/resolve-tenant";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const tenant = await getTenantBySlug((await params).slug);
  return tenant ? { title: tenant.name, description: tenant.intro } : {};
}

// The booking home (DESIGN.md section 7). Same components for every tenant, two structures:
// Juniper Row is a cover and a price board; Stonecrop a split layout with numbered visit types.
export default async function TenantHomePage({ params }: Props) {
  const tenant = await getTenantBySlug((await params).slug);
  if (!tenant) notFound();
  const home = await withTenant(tenant.id, (tx) => loadBookingHome(tx, tenant.id, new Date()));
  if (!home) notFound();
  const copy = tenantCopy(tenant.slug, home.cancellationWindowHours);
  if (copy.openingHours) home.hours = openingHours(copy.openingHours);
  return copy.layout === "visit-types" ? (
    <VisitTypesHome tenant={tenant} home={home} copy={copy} />
  ) : (
    <PriceBoardHome tenant={tenant} home={home} copy={copy} />
  );
}

type HomeProps = { tenant: ResolvedTenant; home: BookingHome; copy: TenantCopy };

const bookHref = (slug: string, serviceId: string) => `/b/${slug}/book/${serviceId}`;

function Policy({ tenant, home, copy }: HomeProps) {
  return (
    <PolicyCard
      policyLine={copy.policyLine}
      depositLine={
        home.services.some((s) => s.depositCents > 0) ? (copy.depositLine ?? undefined) : undefined
      }
      windowHours={home.cancellationWindowHours}
      phone={tenant.phone ? formatUsPhone(tenant.phone) : ""}
    />
  );
}

function NoServices() {
  return (
    <p className="border-t border-rule py-6 text-ink-muted">
      Online booking isn&apos;t open right now. Please call us to book.
    </p>
  );
}

function PriceBoardHome({ tenant, home, copy }: HomeProps) {
  const groups = byCategory(home.services);
  return (
    <main>
      <Cover
        ownLogo={tenant.logoUrl !== null}
        slug={tenant.slug}
        src={tenant.coverUrl}
        alt={`Inside ${tenant.name}`}
      />
      <div className="mx-auto max-w-home px-4 md:px-6">
        <header className="flex flex-col gap-4 border-b border-rule py-8 md:py-10">
          <TenantHeader
            slug={tenant.slug}
            name={tenant.name}
            address={tenant.address}
            logoUrl={tenant.logoUrl}
            variant="home"
          />
          {tenant.intro ? <p className="max-w-prose text-md">{tenant.intro}</p> : null}
        </header>
        <div className="grid gap-x-6 gap-y-16 pt-12 md:grid-cols-12 md:pt-16">
          <section aria-labelledby="services" className="md:col-span-7 lg:col-span-8">
            <h2 id="services" className="sr-only">
              Services and prices
            </h2>
            {home.paused ? (
              <div className="pb-10">
                <BookingPaused phone={tenant.phone} headingLevel="h2" />
              </div>
            ) : null}
            {groups.length === 0 ? <NoServices /> : null}
            <div className="flex flex-col gap-12">
              {groups.map((g, i) => (
                <section key={g.category} aria-labelledby={`group-${i}`}>
                  <h3
                    id={`group-${i}`}
                    className={cn(
                      "border-b border-border-input pb-2 font-display text-xl",
                      // The one break in the grid: the second group's heading hangs into the
                      // left margin, like a section tab on a price board. Narrower
                      // than 1280px the margin has no room for it, so it lines up.
                      i === 1 && "xl:-ml-20",
                    )}
                  >
                    {g.category}
                  </h3>
                  <div>
                    {g.services.map((s) => (
                      <ServiceRow
                        key={s.id}
                        name={s.name}
                        durationMin={s.durationMin}
                        priceCents={s.priceCents}
                        depositCents={s.depositCents}
                        href={home.paused ? undefined : bookHref(tenant.slug, s.id)}
                      />
                    ))}
                  </div>
                  {copy.depositLine && g.services.some((s) => s.depositCents > 0) ? (
                    <p className="pt-3 text-sm text-ink-muted">{copy.depositLine}</p>
                  ) : null}
                </section>
              ))}
            </div>
          </section>
          <aside
            aria-label="Hours and visiting"
            className="flex flex-col gap-10 md:col-span-5 lg:col-span-4"
          >
            <HoursTable days={home.hours} />
            <VisitDetails
              address={tenant.address}
              phone={tenant.phone}
              accessHeading={copy.accessHeading}
              accessLine={copy.accessLine}
            />
            <Policy tenant={tenant} home={home} copy={{ ...copy, depositLine: null }} />
          </aside>
        </div>
      </div>
    </main>
  );
}

function VisitTypesHome({ tenant, home, copy }: HomeProps) {
  const first = home.services.find((s) => s.name === "Initial evaluation") ?? home.services[0];
  return (
    <main className="mx-auto max-w-home px-4 py-10 md:px-6 md:py-16">
      <div className="grid gap-x-6 gap-y-12 md:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-8 md:col-span-5">
          <TenantHeader
            slug={tenant.slug}
            name={tenant.name}
            address={tenant.address}
            logoUrl={tenant.logoUrl}
            variant="home"
            size="compact"
          />
          {tenant.intro ? <p className="text-md">{tenant.intro}</p> : null}
          <HoursTable days={home.hours} />
          <VisitDetails
            address={tenant.address}
            phone={tenant.phone}
            accessHeading={copy.accessHeading}
            accessLine={copy.accessLine}
          />
        </div>
        <section aria-labelledby="visit-types" className="flex flex-col gap-6 md:col-span-7">
          <h2 id="visit-types" className="font-display text-xl md:text-2xl">
            What kind of visit?
          </h2>
          {home.paused ? <BookingPaused phone={tenant.phone} headingLevel="h2" /> : null}
          {home.services.length === 0 ? (
            <NoServices />
          ) : (
            <VisitTypes
              items={home.services.map((s) => ({
                ...s,
                href: home.paused ? undefined : bookHref(tenant.slug, s.id),
              }))}
            />
          )}
          {copy.notSureLine && first && !home.paused ? (
            <p className="text-sm">
              {copy.notSureLine.replace(/Book an initial evaluation\.$/, "")}
              <a
                href={bookHref(tenant.slug, first.id)}
                className="text-accent underline underline-offset-4 hover:text-accent-deep"
              >
                Book an initial evaluation.
              </a>
            </p>
          ) : null}
          <Policy tenant={tenant} home={home} copy={copy} />
        </section>
      </div>
      <div className="mt-16 border-t border-rule pt-12">
        <Practitioners staff={home.staff} heading="Who you'll see" />
      </div>
    </main>
  );
}
