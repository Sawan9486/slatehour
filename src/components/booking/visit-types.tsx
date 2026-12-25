import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { formatCents } from "@/lib/money";

export type VisitType = {
  id: string;
  name: string;
  description: string;
  durationMin: number;
  priceCents: number;
  depositCents: number;
  /** Left out while booking is paused: the visit is listed, not a link. */
  href?: string;
};

/**
 * "What kind of visit?": large numbered choices, like the numbered notes on a printed visit
 * summary. Each is a link to that visit type's time picker.
 */
export function VisitTypes({ items }: { items: VisitType[] }) {
  return (
    <ol className="flex flex-col">
      {items.map((v, i) => (
        <li key={v.id} className="border-t border-rule last:border-b">
          <Row href={v.href}>
            <span
              aria-hidden="true"
              className="num font-display text-2xl leading-none text-accent md:text-3xl"
            >
              {i + 1}
            </span>
            <span className="flex flex-col gap-1">
              <span className="text-md font-medium group-hover:underline group-hover:underline-offset-4">
                <span className="sr-only">{i + 1}. </span>
                {v.name}
              </span>
              {v.description ? (
                <span className="max-w-prose text-sm text-ink-muted">{v.description}</span>
              ) : null}
            </span>
            <span className="num col-start-2 mt-2 flex gap-x-4 text-sm text-ink-muted md:col-start-3 md:mt-0 md:flex-col md:items-end md:gap-1">
              <span>
                {v.durationMin} min · {formatCents(v.priceCents)}
              </span>
              {v.depositCents > 0 ? <span>Deposit {formatCents(v.depositCents)}</span> : null}
            </span>
          </Row>
        </li>
      ))}
    </ol>
  );
}

function Row({ href, children }: { href?: string; children: ReactNode }) {
  const grid = "grid grid-cols-[48px_1fr] gap-x-4 py-5 pr-2 md:grid-cols-[64px_1fr_auto]";
  return href ? (
    <a href={href} className={cn("group hover:bg-paper-raised", grid)}>
      {children}
    </a>
  ) : (
    <div className={grid}>{children}</div>
  );
}
