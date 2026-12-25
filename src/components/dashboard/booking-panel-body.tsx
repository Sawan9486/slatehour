import { formatUsPhone } from "@/lib/phone";
import {
  BookingStatusBadge,
  DepositBadge,
  type BookingStatus,
  type DepositStatus,
} from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { ReactNode } from "react";

export type PanelBooking = {
  client: string;
  email: string;
  service: string;
  staff: string;
  when: string;
  status: BookingStatus;
  deposit: DepositStatus;
  phone?: string | null;
  /** "$245.00". */
  price?: string;
  /** "$60.00" when the service takes a deposit. */
  depositLabel?: string | null;
};

/** Booking detail inside the side panel: the facts, then the actions. */
export function BookingPanelBody({
  booking,
  loading,
  actions,
}: {
  booking?: PanelBooking;
  loading?: boolean;
  /** The live actions; /styleguide shows the default set. */
  actions?: ReactNode;
}) {
  if (loading || !booking) {
    return (
      <div role="status" aria-label="Loading booking" className="flex flex-col gap-4">
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-4 w-32" />
        <div className="flex gap-3 pt-4">
          <Skeleton className="h-10 w-32" />
          <Skeleton className="h-10 w-24" />
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <p className="text-md font-medium">{booking.client}</p>
        <p className="text-sm text-ink-muted">{booking.email}</p>
        {booking.phone ? (
          <p className="num text-sm text-ink-muted">{formatUsPhone(booking.phone)}</p>
        ) : null}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        <dt className="text-ink-muted">When</dt>
        <dd className="num">{booking.when}</dd>
        <dt className="text-ink-muted">Service</dt>
        <dd>
          {booking.service}
          {booking.price ? <span className="num text-ink-muted">, {booking.price}</span> : null}
        </dd>
        <dt className="text-ink-muted">Staff</dt>
        <dd>{booking.staff}</dd>
        <dt className="text-ink-muted">Status</dt>
        <dd>
          <BookingStatusBadge status={booking.status} />
        </dd>
        <dt className="text-ink-muted">Deposit</dt>
        <dd className="flex flex-wrap items-center gap-2">
          <DepositBadge status={booking.deposit} />
          {booking.depositLabel ? <span className="num">{booking.depositLabel}</span> : null}
        </dd>
      </dl>
      {actions ?? <DefaultActions />}
    </div>
  );
}

function DefaultActions() {
  return (
    <div className="flex flex-wrap gap-2 border-t border-rule pt-4">
      <Button size="sm" variant="secondary">
        Mark completed
      </Button>
      <Button size="sm" variant="secondary">
        No-show
      </Button>
      <Button size="sm" variant="danger">
        Cancel booking
      </Button>
      <Button size="sm" variant="quiet">
        Open full record
      </Button>
    </div>
  );
}
