// A booking's full record (PRD F14.2, F25): the facts in a ruled list, and its history as a
// ledger, oldest first. Plain server markup; the actions come in from the page.

import type { ReactNode } from "react";
import { BookingStatusBadge, DepositBadge, EmailKindBadge } from "@/components/ui/badge";
import type { BookingStatus, DepositStatus, EmailKind } from "@/lib/db/values";

export type RecordFact = { label: string; value: ReactNode };

export function BookingFacts({
  client,
  clientHref,
  contact,
  status,
  deposit,
  depositLabel,
  facts,
}: {
  client: string;
  /** The client's record. */
  clientHref?: string;
  /** Email and phone, one per line. */
  contact: string[];
  status: BookingStatus;
  deposit: DepositStatus;
  depositLabel: string | null;
  facts: RecordFact[];
}) {
  return (
    <section aria-labelledby="record-client" className="flex flex-col gap-3">
      <h2 id="record-client" className="text-md font-medium">
        Details
      </h2>
      <div className="flex flex-col gap-1">
        {clientHref ? (
          <a
            href={clientHref}
            className="self-start font-medium text-accent underline-offset-4 hover:underline focus-visible:focus-ring"
          >
            {client}
          </a>
        ) : (
          <p className="font-medium">{client}</p>
        )}
        {contact.map((c) => (
          <p key={c} className="num text-sm break-words text-ink-muted">
            {c}
          </p>
        ))}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 text-sm">
        <Row label="Status">
          <BookingStatusBadge status={status} />
        </Row>
        <Row label="Deposit">
          <span className="flex flex-wrap items-center gap-2">
            <DepositBadge status={deposit} />
            {depositLabel ? <span className="num">{depositLabel}</span> : null}
          </span>
        </Row>
        {facts.map((f) => (
          <Row key={f.label} label={f.label}>
            {f.value}
          </Row>
        ))}
      </dl>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="border-b border-rule py-2 text-ink-muted">{label}</dt>
      <dd className="num min-w-0 border-b border-rule py-2 break-words">{children}</dd>
    </>
  );
}

export type HistoryItem =
  | {
      id: string;
      kind: "event";
      at: string;
      time: string;
      line: string;
      by: string;
      reference: string | null;
    }
  | {
      id: string;
      kind: "email";
      at: string;
      time: string;
      emailKind: EmailKind;
      toName: string;
      href: string;
    };

/** The audit log: every status change, reschedule, payment and email, with who and when. */
export function BookingHistory({ items }: { items: HistoryItem[] }) {
  return (
    <section aria-labelledby="record-history" className="flex flex-col gap-3">
      <h2 id="record-history" className="text-md font-medium">
        History
      </h2>
      {items.length === 0 ? (
        <p className="text-sm text-ink-muted">Nothing recorded yet.</p>
      ) : (
        <ol className="flex flex-col border-t border-rule text-sm">
          {items.map((h) => (
            <li
              key={h.id}
              className="grid grid-cols-1 gap-1 border-b border-rule py-3 sm:grid-cols-[10rem_1fr] sm:gap-4"
            >
              <time dateTime={h.at} className="num text-ink-muted">
                {h.time}
              </time>
              {h.kind === "event" ? (
                <div className="flex flex-col gap-1">
                  <p>{h.line}</p>
                  <p className="text-xs text-ink-muted">
                    {h.by}
                    {h.reference ? (
                      <>
                        {" "}
                        · <span className="num">{h.reference}</span>
                      </>
                    ) : null}
                  </p>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span>Email</span>
                  <EmailKindBadge kind={h.emailKind} />
                  <span className="text-ink-muted">to {h.toName}</span>
                  <a
                    href={h.href}
                    className="inline-flex min-h-12 items-center text-accent underline-offset-4 hover:underline focus-visible:focus-ring md:min-h-10"
                  >
                    Read it in the outbox
                  </a>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
