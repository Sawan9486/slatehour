import type { ReactNode } from "react";
import type { Plan } from "@/lib/db/values";
import { cn } from "@/lib/cn";

export type RateColumn = {
  plan: Plan;
  name: string;
  /** "$29", the USD list price a month; "Free" for Starter. */
  price: string;
  features: string[];
  current: boolean;
  /** Under the features: the subscribe or change button, with what the test really bills. */
  action?: ReactNode;
};

/** The three plans side by side in ruled columns (PRD F16.1); one under another on a phone. */
export function RateCard({ columns }: { columns: RateColumn[] }) {
  return (
    <ul
      aria-label="Plans"
      className="grid border-y border-rule md:grid-cols-3 max-md:[&>li:not(:last-child)]:border-b md:[&>li:not(:last-child)]:border-r [&>li]:border-rule"
    >
      {columns.map((c) => (
        <li
          key={c.plan}
          className={cn(
            "flex flex-col gap-4 py-5 md:px-5",
            c.current && "bg-paper-raised max-md:px-4",
          )}
        >
          <div className="flex flex-col gap-1">
            <p className="flex items-center justify-between gap-2">
              <span className="font-display text-xl">{c.name}</span>
              {c.current ? <span className="text-sm font-medium">Your plan</span> : null}
            </p>
            <p className="num">
              <span className="font-display text-2xl">{c.price}</span>
              {c.price === "Free" ? null : <span className="text-sm text-ink-muted"> a month</span>}
            </p>
          </div>
          <ul className="flex flex-col gap-1 text-sm">
            {c.features.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
          {c.action ? <div className="mt-auto flex flex-col gap-2">{c.action}</div> : null}
        </li>
      ))}
    </ul>
  );
}
