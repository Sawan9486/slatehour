import { Icon } from "@/components/ui/icon";
import { ArrowDown, ArrowUp, Minus } from "@/components/ui/icons";

export type StatChange =
  { direction: "up" | "down"; text: string } | { direction: "flat" } | { direction: "none" };

/** A number set large in tabular figures, its label, and the change against the previous period. */
export function StatFigure({
  label,
  value,
  change,
}: {
  label: string;
  value: string | null;
  change: StatChange;
}) {
  return (
    <div className="flex flex-col gap-1 py-4 pr-6">
      <dt className="text-sm text-ink-muted">{label}</dt>
      <dd className="num font-display text-2xl">
        {value ?? <span className="text-ink-muted">No data</span>}
      </dd>
      <dd className="flex items-center gap-1 text-xs text-ink-muted">
        {change.direction === "up" ? (
          <>
            <Icon icon={ArrowUp} label="Up" />
            {change.text}
          </>
        ) : null}
        {change.direction === "down" ? (
          <>
            <Icon icon={ArrowDown} label="Down" />
            {change.text}
          </>
        ) : null}
        {change.direction === "flat" ? (
          <>
            <Icon icon={Minus} />
            Same as the previous period
          </>
        ) : null}
        {change.direction === "none" ? "Nothing to compare with yet" : null}
      </dd>
    </div>
  );
}

/** One ruled row of figures (not cards): four by default, or five (Stats, PRD F15.2). */
export function StatRow({ children, columns = 4 }: { children: React.ReactNode; columns?: 4 | 5 }) {
  return (
    <dl
      className={
        columns === 4
          ? "grid grid-cols-2 border-y border-rule md:grid-cols-4 [&>div]:border-rule max-md:[&>div:nth-child(odd)]:border-r md:[&>div:not(:last-child)]:border-r [&>div]:pl-4"
          : "grid grid-cols-2 border-y border-rule lg:grid-cols-5 [&>div]:border-rule max-lg:[&>div:nth-child(odd)]:border-r lg:[&>div:not(:last-child)]:border-r [&>div]:pl-4"
      }
    >
      {children}
    </dl>
  );
}
