import { cn } from "@/lib/cn";

/** A segmented control of plain GET links, 2px radius (not pills), as on the outbox. */
export function SegmentedLinks({
  label,
  options,
  className,
}: {
  label: string;
  options: { href: string; label: string; current: boolean }[];
  /** Layout override, such as two to a row on a phone. */
  className?: string;
}) {
  return (
    <nav aria-label={label} className={cn("flex", className)}>
      {options.map((o) => (
        <a
          key={o.label}
          href={o.href}
          aria-current={o.current ? "true" : undefined}
          className={cn(
            "-mr-px inline-flex min-h-12 items-center whitespace-nowrap border border-border-input px-3 text-sm first:rounded-l-sm last:rounded-r-sm focus-visible:focus-ring md:min-h-10",
            o.current ? "bg-ink text-paper-raised" : "bg-paper-raised hover:bg-paper-sunk",
          )}
        >
          {o.label}
        </a>
      ))}
    </nav>
  );
}
