import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Table, TableFrame, TBody, Td, Th, THead, Tr } from "@/components/ui/table";

export type InvoiceRow = {
  id: string;
  date: string;
  /** "May 14 to Jun 13", or null when Razorpay gives no period. */
  period: string | null;
  /** In the currency it was billed in: "₹2,500". */
  amount: string;
  status: { label: string; tone: BadgeTone };
  /** Razorpay's page for it. */
  href: string | null;
};

const link =
  "text-accent underline underline-offset-4 hover:text-accent-deep focus-visible:focus-ring";

function InvoiceLink({ row, className }: { row: InvoiceRow; className?: string }) {
  if (!row.href) return null;
  return (
    <a href={row.href} target="_blank" rel="noopener noreferrer" className={className ?? link}>
      View<span className="sr-only"> the invoice of {row.date} at Razorpay, in a new tab</span>
    </a>
  );
}

/** Invoices as Razorpay has them (PRD F16.3): a table, or a ruled list on a phone. */
export function InvoiceList({ rows }: { rows: InvoiceRow[] }) {
  if (rows.length === 0) {
    return (
      <p className="text-sm text-ink-muted">
        No invoices yet. The first comes with the first payment.
      </p>
    );
  }
  return (
    <>
      <ul aria-label="Invoices" className="flex flex-col border-y border-rule md:hidden">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-col gap-1 border-b border-rule py-3 last:border-b-0">
            <p className="num flex items-center justify-between gap-2">
              <span className="font-medium">{r.date}</span>
              <span className="font-medium">{r.amount}</span>
            </p>
            {r.period ? <p className="num text-sm text-ink-muted">{r.period}</p> : null}
            <p className="flex min-h-12 items-center justify-between gap-2 text-sm">
              <Badge tone={r.status.tone}>{r.status.label}</Badge>
              <InvoiceLink
                row={r}
                className={`inline-flex min-h-12 min-w-12 items-center justify-end ${link}`}
              />
            </p>
          </li>
        ))}
      </ul>
      <TableFrame label="Invoices" className="hidden md:block">
        <Table className="min-w-[560px]">
          <THead>
            <tr>
              <Th>Date</Th>
              <Th>Period</Th>
              <Th numeric>Amount</Th>
              <Th>Status</Th>
              <Th>
                <span className="sr-only">Invoice</span>
              </Th>
            </tr>
          </THead>
          <TBody>
            {rows.map((r) => (
              <Tr key={r.id}>
                <Td className="num whitespace-nowrap">{r.date}</Td>
                <Td className="num whitespace-nowrap">{r.period ?? ""}</Td>
                <Td numeric>{r.amount}</Td>
                <Td>
                  <Badge tone={r.status.tone}>{r.status.label}</Badge>
                </Td>
                <Td>
                  <InvoiceLink row={r} />
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      </TableFrame>
    </>
  );
}
