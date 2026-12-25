import { formatCents } from "@/lib/money";

/** The chosen service in one ruled line: name, duration, price, and a link to change it. */
export function ServiceSummary({
  name,
  durationMin,
  priceCents,
  changeHref,
  changeLabel = "Change service",
}: {
  name: string;
  durationMin: number;
  priceCents: number;
  changeHref: string;
  changeLabel?: string;
}) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-y border-rule py-3">
      <span className="text-md font-medium">{name}</span>
      <span className="num text-sm text-ink-muted">
        {durationMin} min · {formatCents(priceCents)}
      </span>
      <a
        href={changeHref}
        className="ml-auto inline-flex min-h-12 items-center text-sm text-accent underline underline-offset-4 hover:text-accent-deep md:min-h-10"
      >
        {changeLabel}
      </a>
    </div>
  );
}
