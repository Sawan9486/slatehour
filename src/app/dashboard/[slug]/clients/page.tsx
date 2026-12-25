import type { Metadata } from "next";
import { connection } from "next/server";
import { PageHeader } from "@/components/dashboard/page-header";
import { orSkeleton } from "@/components/dashboard/or-skeleton";
import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { Pager } from "@/components/dashboard/pager";
import { buttonClasses } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableFrame, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { withTenant } from "@/lib/db";
import type { Access } from "@/lib/auth/require-role";
import { dashboardAccess } from "@/lib/dashboard/access";
import { ownStaff } from "@/lib/dashboard/calendar-load";
import { clientsPage } from "@/lib/dashboard/clients";
import { tenantFacts } from "@/lib/dashboard/queries";
import { formatUsPhone } from "@/lib/phone";
import { dayOf, shortDateOf } from "@/lib/public/slot-format";

export const metadata: Metadata = { title: "Clients" };

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

// The clients table (PRD F14.3, DESIGN.md section 7): the comfortable density, a search above it,
// 25 a page by last name, read on the server. Staff see the clients who have booked with them.
export default async function ClientsPage({ params, searchParams }: Props) {
  await connection();
  const { slug } = await params;
  const base = `/dashboard/${slug}/clients`;
  const access = await dashboardAccess(slug, base);
  const query = await searchParams;
  return orSkeleton(
    Clients({ access, base, query }),
    <PageSkeleton title="Clients" label="Loading clients" shape="table" />,
  );
}

async function Clients({
  access,
  base,
  query,
}: {
  access: Access;
  base: string;
  query: Record<string, string | string[] | undefined>;
}) {
  const q = one(query.q)?.trim().slice(0, 100) || null;
  const requested = Math.max(1, Math.trunc(Number(one(query.page) ?? "1")) || 1);
  const now = new Date();

  const { zone, list } = await withTenant(access.tenantId, async (tx) => {
    const tenant = await tenantFacts(tx, access.tenantId);
    const list = await clientsPage(tx, { q, page: requested, onlyStaffId: ownStaff(access) });
    return { zone: tenant.timezone, list };
  });

  const thisYear = dayOf(now, zone).slice(0, 4);
  const dateLabel = (iso: string) => {
    const year = dayOf(iso, zone).slice(0, 4);
    return year === thisYear ? shortDateOf(iso, zone) : `${shortDateOf(iso, zone)}, ${year}`;
  };
  const href = (page: number) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (page > 1) p.set("page", String(page));
    const s = p.toString();
    return `${base}${s ? `?${s}` : ""}`;
  };
  const visits = (n: number) => (n === 1 ? "1 visit" : `${n} visits`);

  return (
    <main id="main" className="flex min-w-0 flex-col">
      <PageHeader title="Clients">
        <p className="text-sm text-ink-muted">
          {access.role === "owner"
            ? "Everyone who has booked. Visits count completed appointments."
            : "Clients who have booked with you. Visits count your completed appointments."}
        </p>
      </PageHeader>

      <form
        method="get"
        action={base}
        role="search"
        aria-label="Find a client"
        className="flex flex-wrap items-end gap-3 border-b border-rule px-4 py-4 md:px-8"
      >
        <Input
          id="c-q"
          name="q"
          type="search"
          label="Name, email or phone"
          defaultValue={q ?? ""}
          fieldClassName="w-full sm:w-[320px]"
        />
        <button type="submit" className={buttonClasses("secondary", "sm")}>
          Search
        </button>
        {q ? (
          <a href={base} className={buttonClasses("quiet", "sm")}>
            Clear
          </a>
        ) : null}
      </form>

      <div className="flex flex-col gap-4 px-4 py-6 md:px-8">
        <p className="num text-sm text-ink-muted" role="status">
          {list.total === 1 ? "1 client" : `${list.total} clients`}
          {q ? ` matching “${q}”` : ""}
          {list.pages > 1 ? `, page ${list.page} of ${list.pages}` : ""}
        </p>

        {list.rows.length === 0 ? (
          <p>{q ? "No clients match. Try part of a name or the email." : "No clients yet."}</p>
        ) : (
          <>
            {/* On a phone, a ruled list. */}
            <ul aria-label="Clients" className="flex flex-col border-y border-rule md:hidden">
              {list.rows.map((c) => (
                <li
                  key={c.id}
                  className="flex flex-col gap-1 border-b border-rule py-3 last:border-b-0"
                >
                  <a
                    href={`${base}/${c.id}`}
                    className="inline-flex min-h-12 items-center font-medium underline-offset-4 hover:underline focus-visible:focus-ring"
                  >
                    {c.name}
                  </a>
                  <p className="text-sm break-words text-ink-muted">{c.email}</p>
                  <p className="num text-sm">
                    {visits(c.visits)}
                    {c.lastVisitIso ? `, last ${dateLabel(c.lastVisitIso)}` : ""}
                    {c.noShows ? `, ${c.noShows} no-show${c.noShows === 1 ? "" : "s"}` : ""}
                  </p>
                </li>
              ))}
            </ul>
            <TableFrame label="Clients" className="hidden md:block">
              <Table density="comfortable" className="min-w-[680px]">
                <THead>
                  <tr>
                    <Th>Name</Th>
                    <Th>Phone</Th>
                    <Th numeric>Visits</Th>
                    <Th>Last visit</Th>
                    <Th numeric>No-shows</Th>
                  </tr>
                </THead>
                <TBody>
                  {list.rows.map((c) => (
                    <Tr key={c.id}>
                      <Td>
                        <a
                          href={`${base}/${c.id}`}
                          className="block font-medium underline-offset-4 hover:underline focus-visible:focus-ring"
                        >
                          {c.name}
                        </a>
                        <span className="text-sm text-ink-muted">{c.email}</span>
                      </Td>
                      <Td className="whitespace-nowrap">
                        {c.phone ? (
                          formatUsPhone(c.phone)
                        ) : (
                          <span className="text-ink-muted">None</span>
                        )}
                      </Td>
                      <Td numeric>{c.visits}</Td>
                      <Td className="whitespace-nowrap">
                        {c.lastVisitIso ? (
                          dateLabel(c.lastVisitIso)
                        ) : (
                          <span className="text-ink-muted">Not yet</span>
                        )}
                      </Td>
                      <Td numeric>{c.noShows}</Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            </TableFrame>
          </>
        )}

        <Pager page={list.page} pages={list.pages} hrefFor={href} />
      </div>
    </main>
  );
}
