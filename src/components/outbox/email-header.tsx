import { Icon } from "@/components/ui/icon";
import { Info } from "@/components/ui/icons";
import { Address } from "./address";

export type EmailHeaderProps = {
  from: string;
  to: string;
  date: string;
  subject: string;
  attachment?: string;
};

/** Set like the address block of a letter: a two-column definition list on ruled lines. */
export function EmailHeader({ from, to, date, subject, attachment }: EmailHeaderProps) {
  const rows: Array<[string, string]> = [
    ["From", from],
    ["To", to],
    ["Date", date],
    ["Subject", subject],
  ];
  if (attachment) rows.push(["Attachment", attachment]);
  return (
    <dl className="grid grid-cols-[96px_1fr] text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="col-span-2 grid grid-cols-subgrid border-b border-rule py-2">
          <dt className="text-ink-muted">{k}</dt>
          <dd className="min-w-0 break-words">
            {k === "From" || k === "To" ? <Address text={v} /> : v}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** States plainly that nothing was delivered (or that only the developer got a copy). */
export function DeliveryStrip({
  delivery,
  wouldGoTo,
}: {
  delivery: "outbox" | "owner_copy";
  wouldGoTo: string;
}) {
  return (
    <p className="flex items-start gap-2 bg-info-wash px-4 py-3 text-sm text-info">
      <span className="flex h-5 items-center">
        <Icon icon={Info} />
      </span>
      <span className="text-ink">
        {delivery === "outbox" ? (
          <>
            Not sent: demo outbox only. With a domain this would go to <Address text={wouldGoTo} />.
          </>
        ) : (
          <>Copy sent to the developer&apos;s inbox. The client address was not used.</>
        )}
      </span>
    </p>
  );
}
