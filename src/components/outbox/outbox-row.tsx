import { cn } from "@/lib/cn";
import { EmailKindBadge, type EmailKind } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { Paperclip } from "@/components/ui/icons";

export type OutboxRowProps = {
  time: string;
  recipient: string;
  subject: string;
  kind: EmailKind;
  hasIcs?: boolean;
  href: string;
  selected?: boolean;
  preview?: "hover" | "focus";
};

/** One ledger line: time, recipient, subject cut with an ellipsis, kind badge at the right edge. */
export function OutboxRow({
  time,
  recipient,
  subject,
  kind,
  hasIcs,
  href,
  selected,
  preview,
}: OutboxRowProps) {
  return (
    <a
      href={href}
      aria-current={selected ? "true" : undefined}
      data-preview={preview}
      className={cn(
        "grid grid-cols-[56px_1fr_auto] items-start gap-x-2 border-b border-l-3 border-rule py-3 pr-3 pl-2",
        "data-[preview=focus]:focus-ring",
        // Selected and unselected never share a color class, so CSS order can't decide.
        selected
          ? "border-l-accent bg-accent-wash"
          : "border-l-transparent bg-paper-raised hover:bg-paper data-[preview=hover]:bg-paper",
      )}
    >
      <span className="num pt-1 text-xs text-ink-muted">{time}</span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-medium text-ink">{recipient}</span>
        <span className="truncate text-sm text-ink-muted">{subject}</span>
      </span>
      <span className="flex items-center gap-2">
        {hasIcs ? (
          <Icon icon={Paperclip} label="Has calendar attachment" className="text-ink-muted" />
        ) : null}
        <EmailKindBadge kind={kind} />
      </span>
    </a>
  );
}

/** Day heading for the ledger: display face over a --border-input rule. */
export function LedgerDay({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="border-b border-border-input pt-6 pb-2 font-display text-lg">{children}</h3>
  );
}
