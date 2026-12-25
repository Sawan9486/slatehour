import { cn } from "@/lib/cn";
import { formatCents } from "@/lib/money";

export type ServiceRowProps = {
  name: string;
  durationMin: number;
  priceCents: number;
  depositCents?: number;
  description?: string;
  href?: string;
  selected?: boolean;
  /** Shown instead of a link when no staff can take it, e.g. "No staff this week". */
  unavailable?: string;
  preview?: "hover" | "focus";
};

/** One line of the price board: name, duration, dot leaders, price on the right. */
export function ServiceRow({
  name,
  durationMin,
  priceCents,
  depositCents = 0,
  description,
  href,
  selected,
  unavailable,
  preview,
}: ServiceRowProps) {
  const body = (
    <>
      <span className="flex items-baseline gap-3">
        <span className={cn("text-md font-medium", unavailable ? "text-ink-muted" : "text-ink")}>
          {name}
        </span>
        <span
          aria-hidden="true"
          className="min-w-8 flex-1 -translate-y-1 border-b border-dotted border-border-input"
        />
        <span className="num text-md font-medium">{formatCents(priceCents)}</span>
      </span>
      <span className="mt-1 flex flex-wrap gap-x-4 text-sm text-ink-muted">
        <span className="num">{durationMin} min</span>
        {depositCents > 0 ? (
          <span className="num">Deposit {formatCents(depositCents)} at booking</span>
        ) : null}
        {unavailable ? <span className="text-ink">{unavailable}</span> : null}
      </span>
      {description ? (
        <span className="mt-1 block max-w-prose text-sm text-ink-muted">{description}</span>
      ) : null}
    </>
  );

  const shell = "block border-b border-rule py-4 pr-2 pl-3 border-l-3";
  if (unavailable || !href) {
    return (
      <div
        aria-disabled={unavailable ? true : undefined}
        className={cn(shell, "border-l-transparent")}
      >
        {body}
      </div>
    );
  }
  return (
    <a
      href={href}
      aria-current={selected ? "true" : undefined}
      data-preview={preview}
      className={cn(
        shell,
        "data-[preview=focus]:focus-ring",
        selected
          ? "border-l-accent bg-accent-wash"
          : "border-l-transparent hover:bg-paper-raised data-[preview=hover]:bg-paper-raised",
      )}
    >
      {body}
    </a>
  );
}
