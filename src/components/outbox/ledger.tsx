import { Fragment } from "react";
import type { OutboxRowData } from "@/lib/outbox/queries";
import { dayOf, longDateOf, wallOf } from "@/lib/public/slot-format";
import { LedgerDay, OutboxRow } from "./outbox-row";

/** The carbon-copy book: rows grouped under day headings, in the business's zone. */
export function Ledger({
  rows,
  zone,
  selectedId,
  hrefFor,
  label,
}: {
  rows: OutboxRowData[];
  zone: string;
  selectedId?: string;
  hrefFor: (id: string) => string;
  label: string;
}) {
  const days = rows.map((r) => dayOf(r.createdAt, zone));
  return (
    <nav aria-label={label} className="flex flex-col">
      {rows.map((r, i) => {
        const heading = days[i] !== days[i - 1] ? longDateOf(r.createdAt, zone) : null;
        return (
          <Fragment key={r.id}>
            {heading ? <LedgerDay>{heading}</LedgerDay> : null}
            <OutboxRow
              time={wallOf(r.createdAt, zone)}
              recipient={r.toName}
              subject={r.subject}
              kind={r.kind}
              hasIcs={r.hasIcs}
              href={hrefFor(r.id)}
              selected={r.id === selectedId}
            />
          </Fragment>
        );
      })}
    </nav>
  );
}
