import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { BackLink } from "@/components/dashboard/back-link";
import { PageHeader } from "@/components/dashboard/page-header";
import { PlanFull } from "@/components/dashboard/plan-full";
import { StaffForm, type StaffValues } from "@/components/dashboard/staff-form";
import { withTenant } from "@/lib/db";
import { dashboardAccess } from "@/lib/dashboard/access";
import { listServices, listStaff } from "@/lib/dashboard/catalog";
import { canAddActiveStaff, limitsFor, planForStaff, PLAN_LIMITS } from "@/lib/dashboard/plans";
import { tenantFacts } from "@/lib/dashboard/queries";
import { formatCents } from "@/lib/money";

export const metadata: Metadata = { title: "Staff member" };

type Props = { params: Promise<{ slug: string; id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Add (`/staff/new`) or edit a staff member. Owner only. A new person on a full plan meets the
// upgrade prompt (F22) instead of a form they couldn't save as active.
export default async function StaffEditPage({ params }: Props) {
  await connection();
  const { slug, id } = await params;
  const base = `/dashboard/${slug}`;
  const access = await dashboardAccess(slug, `${base}/staff/${id}`, "owner");
  const isNew = id === "new";
  if (!isNew && !UUID.test(id)) notFound();

  const { people, services, tenant } = await withTenant(access.tenantId, async (tx) => ({
    people: await listStaff(tx),
    services: await listServices(tx),
    tenant: await tenantFacts(tx, access.tenantId),
  }));
  const current = isNew ? null : people.find((p) => p.id === id);
  if (!isNew && !current) notFound();
  const limits = limitsFor(tenant.plan);
  const active = people.filter((p) => p.active).length;
  const full = isNew && !canAddActiveStaff(tenant.plan, active);
  const next = planForStaff(active + 1);

  const values: StaffValues = current
    ? {
        displayName: current.displayName,
        credentials: current.credentials ?? "",
        bio: current.bio,
        sortOrder: String(current.sortOrder),
        active: current.active,
        serviceIds: current.serviceIds,
      }
    : {
        displayName: "",
        credentials: "",
        bio: "",
        sortOrder: String((people.at(-1)?.sortOrder ?? 0) + 1),
        active: true,
        serviceIds: [],
      };

  return (
    <main id="main" className="flex min-w-0 flex-col">
      <BackLink href={`${base}/staff`}>All staff</BackLink>
      <PageHeader title={current ? current.displayName : "New staff member"}>
        {current ? (
          <a
            href={`${base}/hours?staff=${current.id}`}
            className="self-start text-sm text-accent underline-offset-4 hover:underline focus-visible:focus-ring"
          >
            Hours, breaks and time off
          </a>
        ) : null}
      </PageHeader>
      <div className="px-4 py-6 md:px-8">
        {full ? (
          <PlanFull
            planLabel={limits.label}
            limit={limits.staff}
            next={next ? PLAN_LIMITS[next] : null}
            billingHref={`${base}/billing`}
            backHref={`${base}/staff`}
          />
        ) : (
          <StaffForm
            slug={slug}
            id={current?.id ?? null}
            values={values}
            services={services.map((s) => ({
              id: s.id,
              name: s.name,
              detail: `${s.durationMin} min, ${formatCents(s.priceCents)}${s.active ? "" : ", off"}`,
            }))}
          />
        )}
      </div>
    </main>
  );
}
