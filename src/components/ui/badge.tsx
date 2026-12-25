import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type BadgeTone = "success" | "warning" | "error" | "info" | "neutral";

const tones: Record<BadgeTone, string> = {
  success: "bg-success-wash text-success",
  warning: "bg-warning-wash text-warning",
  error: "bg-error-wash text-error",
  // Pale blue, not the demo strip's amber, which would read as a warning.
  info: "bg-primary-wash text-info",
  neutral: "bg-paper-sunk text-ink-muted",
};

/** Status never by color alone: every badge carries its word. */
export function Badge({
  tone,
  children,
  className,
}: {
  tone: BadgeTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center rounded-sm px-2 text-xs font-medium whitespace-nowrap",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export type BookingStatus =
  "pending_payment" | "confirmed" | "completed" | "no_show" | "canceled" | "expired";

export const bookingStatus: Record<BookingStatus, { label: string; tone: BadgeTone }> = {
  confirmed: { label: "Confirmed", tone: "success" },
  pending_payment: { label: "Pending payment", tone: "warning" },
  completed: { label: "Completed", tone: "neutral" },
  no_show: { label: "No-show", tone: "error" },
  canceled: { label: "Canceled", tone: "error" },
  expired: { label: "Expired", tone: "neutral" },
};

export type DepositStatus = "none" | "pending" | "paid" | "refund_due" | "refunded" | "forfeited";

export const depositStatus: Record<
  Exclude<DepositStatus, "none">,
  { label: string; tone: BadgeTone }
> = {
  pending: { label: "Deposit pending", tone: "warning" },
  paid: { label: "Paid", tone: "success" },
  refund_due: { label: "Refund due", tone: "warning" },
  refunded: { label: "Refunded", tone: "info" },
  forfeited: { label: "Forfeited", tone: "neutral" },
};

export type EmailKind =
  "confirmed" | "changed" | "canceled" | "reminder" | "manage_links" | "new_booking";

export const emailKind: Record<EmailKind, { label: string; tone: BadgeTone }> = {
  confirmed: { label: "Confirmed", tone: "success" },
  changed: { label: "Changed", tone: "info" },
  canceled: { label: "Canceled", tone: "error" },
  reminder: { label: "Reminder", tone: "warning" },
  manage_links: { label: "Manage links", tone: "neutral" },
  new_booking: { label: "New booking", tone: "neutral" },
};

export function BookingStatusBadge({ status }: { status: BookingStatus }) {
  const s = bookingStatus[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function DepositBadge({ status }: { status: DepositStatus }) {
  if (status === "none") return <span className="text-ink-muted">No deposit</span>;
  const s = depositStatus[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function EmailKindBadge({ kind }: { kind: EmailKind }) {
  const s = emailKind[kind];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
