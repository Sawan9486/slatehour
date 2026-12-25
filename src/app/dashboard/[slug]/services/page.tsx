import type { Metadata } from "next";
import { connection } from "next/server";
import { PageHeader } from "@/components/dashboard/page-header";
import { orSkeleton } from "@/components/dashboard/or-skeleton";
import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableFrame, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { withTenant } from "@/lib/db";
import type { Access } from "@/lib/auth/require-role";
import { dashboardAccess } from "@/lib/dashboard/access";
import { listServices, type ServiceListItem } from "@/lib/dashboard/catalog";
import { formatCents } from "@/lib/money";

export const metadata: Metadata = { title: "Services" };

type Props = { params: Promise<{ slug: string }> };

/** "60 min", "10 min before, 15 min after". */
const buffers = (s: ServiceListItem) =>
  [
    s.bufferBeforeMin ? `${s.bufferBeforeMin} before` : null,
    s.bufferAfterMin ? `${s.bufferAfterMin} after` : null,
  ]
    .filter(Boolean)
    .join(", ") || "None";

/** Whether the booking page shows it (F3.4, F3.5), and why not. */
function shown(s: ServiceListItem): { tone: "success" | "warning" | "neutral"; label: string } {
  if (!s.active) return { tone: "neutral", label: "Off" };
  if (s.staffNames.length === 0) return { tone: "warning", label: "No active staff" };
  return { tone: "success", label: "Bookable" };
}

// Services (PRD F3): one table in the booking page's order, grouped as the booking page groups
// them. Owners open a row to edit it; staff read the list (F12.3).
export default async function ServicesPage({ params }: Props) {
  await connection();
  const { slug } = await params;
  const base = `/dashboard/${slug}/services`;
  const access = await dashboardAccess(slug, base);
  return orSkeleton(
    Services({ access, base }),
    <PageSkeleton title="Services" label="Loading services" shape="table" />,
  );
}

async function Services({ access, base }: { access: Access; base: string }) {
  const list = await withTenant(access.tenantId, (tx) => listServices(tx));
  const owner = access.role === "owner";
  const hidden = list.filter((s) => s.active && s.staffNames.length === 0);

  return (
    <main id="main" className="flex min-w-0 flex-col">
      <PageHeader
        title="Services"
        actions={
          owner ? (
            <a href={`${base}/new`} className={buttonClasses("primary", "sm")}>
              Add service
            </a>
          ) : null
        }
      >
        <p className="text-sm text-ink-muted">
          {owner
            ? "In the order the booking page shows them. Changes apply to new bookings; bookings already made keep their price."
            : "What the business offers. Only the owner can change these."}
        </p>
      </PageHeader>

      <div className="flex flex-col gap-4 px-4 py-6 md:px-8">
        {hidden.length > 0 ? (
          <p role="status" className="border-l-3 border-warning bg-warning-wash px-4 py-3 text-sm">
            {hidden.length === 1 ? `${hidden[0]!.name} has` : `${hidden.length} services have`} no
            active staff, so {hidden.length === 1 ? "it isn't" : "they aren't"} on the booking page.{" "}
            {owner ? "Link someone to it on the Staff page." : null}
          </p>
        ) : null}

        {list.length === 0 ? (
          <EmptyState title="No services yet.">
            {owner
              ? "Add the first one and link someone to it: then clients can book it."
              : "The owner hasn't added any."}
          </EmptyState>
        ) : (
          <>
            <ul aria-label="Services" className="flex flex-col border-y border-rule xl:hidden">
              {list.map((s) => (
                <li
                  key={s.id}
                  className="flex flex-col gap-1 border-b border-rule py-3 last:border-b-0"
                >
                  <p className="flex flex-wrap items-center justify-between gap-2">
                    {owner ? (
                      <a
                        href={`${base}/${s.id}`}
                        className="inline-flex min-h-12 items-center font-medium underline-offset-4 hover:underline focus-visible:focus-ring"
                      >
                        {s.name}
                      </a>
                    ) : (
                      <span className="font-medium">{s.name}</span>
                    )}
                    <Badge tone={shown(s).tone}>{shown(s).label}</Badge>
                  </p>
                  <p className="num text-sm text-ink-muted">
                    {s.category}, {s.durationMin} min, {formatCents(s.priceCents)}
                    {s.depositCents ? `, ${formatCents(s.depositCents)} deposit` : ""}
                  </p>
                </li>
              ))}
            </ul>

            <TableFrame label="Services" className="hidden xl:block">
              <Table className="min-w-[880px]">
                <THead>
                  <tr>
                    <Th>Service</Th>
                    <Th>Group</Th>
                    <Th numeric>Length</Th>
                    <Th numeric>Price</Th>
                    <Th numeric>Deposit</Th>
                    <Th>Buffers</Th>
                    <Th>Staff</Th>
                    <Th>Booking page</Th>
                  </tr>
                </THead>
                <TBody>
                  {list.map((s) => (
                    <Tr key={s.id}>
                      <Td>
                        {owner ? (
                          <a
                            href={`${base}/${s.id}`}
                            className="font-medium underline-offset-4 hover:underline focus-visible:focus-ring"
                          >
                            {s.name}
                          </a>
                        ) : (
                          <span className="font-medium">{s.name}</span>
                        )}
                      </Td>
                      <Td>{s.category}</Td>
                      <Td numeric className="whitespace-nowrap">
                        {s.durationMin} min
                      </Td>
                      <Td numeric>{formatCents(s.priceCents)}</Td>
                      <Td numeric>
                        {s.depositCents ? (
                          formatCents(s.depositCents)
                        ) : (
                          <span className="text-ink-muted">None</span>
                        )}
                      </Td>
                      <Td className="whitespace-nowrap">{buffers(s)}</Td>
                      <Td>
                        {s.staffNames.length ? (
                          s.staffNames.join(", ")
                        ) : (
                          <span className="text-ink-muted">Nobody</span>
                        )}
                      </Td>
                      <Td>
                        <Badge tone={shown(s).tone}>{shown(s).label}</Badge>
                      </Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            </TableFrame>
          </>
        )}
      </div>
    </main>
  );
}
