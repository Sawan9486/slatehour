import { emailKind, type EmailKind } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";

const KINDS = Object.keys(emailKind) as EmailKind[];

/** Kind as a segmented control with 2px radius (not pills), and a search box. Plain GET links. */
export function OutboxFilters({
  kind,
  q,
  hrefFor,
}: {
  kind?: EmailKind;
  q?: string;
  hrefFor: (kind: EmailKind | undefined) => string;
}) {
  const options: Array<{ key: EmailKind | undefined; label: string }> = [
    { key: undefined, label: "All" },
    ...KINDS.map((k) => ({ key: k, label: emailKind[k].label })),
  ];
  return (
    <div className="flex flex-col gap-3">
      <nav aria-label="Show emails of kind" className="flex flex-wrap">
        {options.map((o) => {
          const current = o.key === kind;
          return (
            <a
              key={o.label}
              href={hrefFor(o.key)}
              aria-current={current ? "true" : undefined}
              className={cn(
                "-mr-px -mb-px inline-flex min-h-12 items-center border border-border-input px-3 text-sm first:rounded-l-sm last:rounded-r-sm",
                current ? "bg-ink text-paper-raised" : "bg-paper-raised hover:bg-paper-sunk",
              )}
            >
              {o.label}
            </a>
          );
        })}
      </nav>
      <form method="get" role="search" className="flex items-end gap-2">
        {kind ? <input type="hidden" name="kind" value={kind} /> : null}
        <Input
          id="outbox-q"
          name="q"
          type="search"
          label="Search by client name or email"
          defaultValue={q}
          maxLength={100}
          fieldClassName="flex-1"
        />
        <button type="submit" className={buttonClasses("secondary", "md")}>
          Search
        </button>
      </form>
    </div>
  );
}
