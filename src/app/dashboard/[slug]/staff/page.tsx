import type { Metadata } from "next";
import { connection } from "next/server";
import { PageHeader } from "@/components/dashboard/page-header";
import { orSkeleton } from "@/components/dashboard/or-skeleton";
import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Table, TableFrame, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { withTenant } from "@/lib/db";
import type { Access } from "@/lib/auth/require-role";
import { dashboardAccess } from "@/lib/dashboard/access";
import { listServices, listStaff } from "@/lib/dashboard/catalog";
import { limitsFor } from "@/lib/dashboard/plans";
import { tenantFacts } from "@/lib/dashboard/queries";

export const metadata: Metadata = { title: "Staff" };

type Props = { params: Promise<{ slug: string }> };

// Staff (PRD F3.3): who works here, what they offer, and how many places the plan has (F22).
// Owners open a row to edit; staff read the list and open their own hours.
export default async function StaffPage({ params }: Props) {
  await connection();
  const { slug } = await params;
  const base = `/dashboard/${slug}`;
  const access = await dashboardAccess(slug, `${base}/staff`);
  return orSkeleton(
    People({ access, base }),
    <PageSkeleton title="Staff" label="Loading staff" shape="table" />,
  );
}

async function People({ access, base }: { access: Access; base: string }) {
  const { people, services, tenant } = await withTenant(access.tenantId, async (tx) => ({
    people: await listStaff(tx),
    services: await listServices(tx),
    tenant: await tenantFacts(tx, access.tenantId),
  }));
  const owner = access.role === "owner";
  const limits = limitsFor(tenant.plan);
  const active = people.filter((p) => p.active).length;
  const names = (ids: string[]) => services.filter((s) => ids.includes(s.id)).map((s) => s.name);

  return (
    <main id="main" className="flex min-w-0 flex-col">
      <PageHeader
        title="Staff"
        actions={
          owner ? (
            <a href={`${base}/staff/new`} className={buttonClasses("primary", "sm")}>
              Add staff member
            </a>
          ) : null
        }
      >
        <p className="num text-sm text-ink-muted">
          {owner
            ? active > limits.staff
              ? `${active} active on ${limits.label}, which has room for ${limits.staff}. Everyone keeps working; you can't add anyone until you change plan or turn someone off.`
              : `${active} of ${limits.staff} active places used on ${limits.label}.`
            : "Who works here. Only the owner can change this; your breaks and time off are on the Hours page."}
        </p>
      </PageHeader>

      <div className="flex flex-col gap-4 px-4 py-6 md:px-8">
        <ul aria-label="Staff" className="flex flex-col border-y border-rule md:hidden">
          {people.map((p) => (
            <li
              key={p.id}
              className="flex flex-col gap-1 border-b border-rule py-3 last:border-b-0"
            >
              <p className="flex flex-wrap items-center justify-between gap-2">
                {owner ? (
                  <a
                    href={`${base}/staff/${p.id}`}
                    className="inline-flex min-h-12 items-center font-medium underline-offset-4 hover:underline focus-visible:focus-ring"
                  >
                    {p.displayName}
                  </a>
                ) : (
                  <span className="font-medium">{p.displayName}</span>
                )}
                <Badge tone={p.active ? "success" : "neutral"}>{p.active ? "Active" : "Off"}</Badge>
              </p>
              <p className="text-sm text-ink-muted">
                {names(p.serviceIds).join(", ") || "No services"}
              </p>
            </li>
          ))}
        </ul>

        <TableFrame label="Staff" className="hidden md:block">
          <Table density="comfortable" className="min-w-[680px]">
            <THead>
              <tr>
                <Th>Name</Th>
                <Th>Services</Th>
                <Th>Status</Th>
                <Th>Schedule</Th>
              </tr>
            </THead>
            <TBody>
              {people.map((p) => (
                <Tr key={p.id}>
                  <Td>
                    {owner ? (
                      <a
                        href={`${base}/staff/${p.id}`}
                        className="block font-medium underline-offset-4 hover:underline focus-visible:focus-ring"
                      >
                        {p.displayName}
                        {p.credentials ? `, ${p.credentials}` : ""}
                      </a>
                    ) : (
                      <span className="block font-medium">
                        {p.displayName}
                        {p.credentials ? `, ${p.credentials}` : ""}
                      </span>
                    )}
                    {p.bio ? (
                      <span className="block max-w-prose text-sm text-ink-muted">{p.bio}</span>
                    ) : null}
                  </Td>
                  <Td className="text-sm">
                    {names(p.serviceIds).join(", ") || <span className="text-ink-muted">None</span>}
                  </Td>
                  <Td>
                    <Badge tone={p.active ? "success" : "neutral"}>
                      {p.active ? "Active" : "Off"}
                    </Badge>
                  </Td>
                  <Td>
                    {owner || access.staffId === p.id ? (
                      <a
                        href={`${base}/hours?staff=${p.id}`}
                        className="text-sm whitespace-nowrap text-accent underline-offset-4 hover:underline focus-visible:focus-ring"
                      >
                        Hours and time off
                      </a>
                    ) : null}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </TableFrame>
      </div>
    </main>
  );
}
