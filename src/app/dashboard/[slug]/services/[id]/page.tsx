import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { BackLink } from "@/components/dashboard/back-link";
import { PageHeader } from "@/components/dashboard/page-header";
import { ServiceForm } from "@/components/dashboard/service-form";
import { EMPTY_SERVICE, type ServiceValues } from "@/components/dashboard/service-values";
import { withTenant } from "@/lib/db";
import { dashboardAccess } from "@/lib/dashboard/access";
import { listServices } from "@/lib/dashboard/catalog";
import { limitsFor } from "@/lib/dashboard/plans";
import { tenantFacts } from "@/lib/dashboard/queries";

export const metadata: Metadata = { title: "Service" };

type Props = { params: Promise<{ slug: string; id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dollars = (cents: number) =>
  cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);

// Add (`/services/new`) or edit a service. Owner only; staff get a 404 here, like any owner page.
export default async function ServiceEditPage({ params }: Props) {
  await connection();
  const { slug, id } = await params;
  const base = `/dashboard/${slug}/services`;
  const access = await dashboardAccess(slug, `${base}/${id}`, "owner");
  const isNew = id === "new";
  if (!isNew && !UUID.test(id)) notFound();

  const { list, tenant } = await withTenant(access.tenantId, async (tx) => ({
    list: await listServices(tx),
    tenant: await tenantFacts(tx, access.tenantId),
  }));
  const current = isNew ? null : list.find((s) => s.id === id);
  if (!isNew && !current) notFound();
  const limits = limitsFor(tenant.plan);

  const values: ServiceValues = current
    ? {
        name: current.name,
        category: current.category,
        description: current.description,
        durationMin: String(current.durationMin),
        price: dollars(current.priceCents),
        deposit: current.depositCents ? dollars(current.depositCents) : "",
        bufferBeforeMin: String(current.bufferBeforeMin),
        bufferAfterMin: String(current.bufferAfterMin),
        sortOrder: String(current.sortOrder),
        active: current.active,
      }
    : { ...EMPTY_SERVICE, sortOrder: String((list.at(-1)?.sortOrder ?? 0) + 1) };

  return (
    <main id="main" className="flex min-w-0 flex-col">
      <BackLink href={base}>All services</BackLink>
      <PageHeader title={current ? current.name : "New service"}>
        {current ? (
          <p className="text-sm text-ink-muted">
            {current.staffNames.length
              ? `Offered by ${current.staffNames.join(", ")}.`
              : "Nobody active offers this yet; link someone on the Staff page."}
          </p>
        ) : null}
      </PageHeader>
      <div className="px-4 py-6 md:px-8">
        <ServiceForm
          slug={slug}
          id={current?.id ?? null}
          values={values}
          categories={[...new Set(list.map((s) => s.category))]}
          depositsAllowed={limits.deposits}
          planLabel={limits.label}
        />
      </div>
    </main>
  );
}
