"use client";

// The live calendar (PRD F13): the grid or its list, and the side panel. At 1280px and wider the
// panel docks beside the grid so the day stays in view; narrower, it slides over as a sheet.
// The open booking is kept in ?booking= so a link (or a reload) opens the same one.

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/ui/icon";
import { Plus, X } from "@/components/ui/icons";
import { Button } from "@/components/ui/button";
import { BookingStatusBadge, DepositBadge } from "@/components/ui/badge";
import { Table, TableFrame, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";
import type { CalBooking, CalColumn, CalView } from "@/lib/dashboard/calendar";
import { BookingPanelBody } from "./booking-panel-body";
import { BookingActions } from "./booking-actions";
import { CalendarGrid, ROW_PX } from "./calendar-grid";
import { NewBookingForm, type NewSlot, type ServiceOption } from "./new-booking-form";
import { SidePanel } from "./side-panel";
import { StaffSwatch } from "./staff-color";

export type CalendarViewProps = {
  slug: string;
  /** /dashboard/{slug}, for links to a booking's full record. */
  base: string;
  view: CalView;
  mode: "grid" | "list";
  label: string;
  memberRole: "owner" | "staff";
  ownStaffId: string | null;
  services: ServiceOption[];
  staff: { id: string; name: string }[];
  /** The business's today and the minute now, for what a click may book. */
  today: string;
  nowMin: number;
  /** Epoch ms now, for which actions a booking offers (started or not). */
  nowMs: number;
  windowHours: number;
  selectedId: string | null;
  toolbar: ReactNode;
};

const WIDE = "(min-width: 1280px)";
function useWide(): boolean {
  return useSyncExternalStore(
    (change) => {
      const mq = window.matchMedia(WIDE);
      mq.addEventListener("change", change);
      return () => mq.removeEventListener("change", change);
    },
    () => window.matchMedia(WIDE).matches,
    () => true,
  );
}

type Panel = { kind: "booking"; id: string } | { kind: "new"; slot: NewSlot } | null;

export function CalendarView(props: CalendarViewProps) {
  const { view, memberRole, ownStaffId, today, nowMin } = props;
  const router = useRouter();
  const toast = useToast();
  const wide = useWide();
  const [panel, setPanel] = useState<Panel>(
    props.selectedId ? { kind: "booking", id: props.selectedId } : null,
  );
  const scroller = useRef<HTMLDivElement>(null);

  const all = useMemo(() => view.columns.flatMap((c) => c.bookings), [view]);
  const selected = panel?.kind === "booking" ? all.find((b) => b.id === panel.id) : undefined;

  // Keep ?booking= in step with the panel, without a navigation.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (selected) url.searchParams.set("booking", selected.id);
    else url.searchParams.delete("booking");
    window.history.replaceState(window.history.state, "", url);
  }, [selected]);

  // Open on the now line (or the first booking), not at the top of the day.
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const focusMin =
      view.nowMin ?? Math.min(...all.map((b) => b.startMin), view.endMin) ?? view.startMin;
    const target = ((focusMin - view.startMin) / 15) * ROW_PX - box.clientHeight / 3;
    box.scrollTop = Math.max(0, target);
    // Only when the view itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.startMin, view.endMin, view.columns.length]);

  const canCreate = (c: CalColumn) =>
    c.staffId !== null && (memberRole === "owner" || c.staffId === ownStaffId) && c.date >= today;
  const earliestMin = (c: CalColumn) => (c.date === today ? Math.ceil(nowMin / 15) * 15 : 0);

  const people =
    memberRole === "owner" ? props.staff : props.staff.filter((s) => s.id === ownStaffId);
  const dates = [...new Set(view.columns.map((c) => c.date))].filter((d) => d >= today);

  function openNew(slot?: Partial<NewSlot>) {
    const firstCol = view.columns.find(canCreate) ?? view.columns[0];
    const date =
      slot?.date ?? (dates.includes(firstCol?.date ?? "") ? firstCol!.date : (dates[0] ?? today));
    setPanel({
      kind: "new",
      slot: {
        staffId: slot?.staffId ?? firstCol?.staffId ?? people[0]?.id ?? "",
        date,
        minute:
          slot?.minute ?? Math.max(view.startMin, date === today ? Math.ceil(nowMin / 15) * 15 : 0),
      },
    });
  }

  const close = () => setPanel(null);
  const panelTitle = selected
    ? `${selected.client}, ${selected.startLabel}`
    : panel?.kind === "new"
      ? "New booking"
      : "";

  const body =
    panel?.kind === "booking" && selected ? (
      <BookingPanelBody
        booking={{
          client: selected.client,
          email: selected.email,
          phone: selected.phone,
          service: selected.service,
          price: selected.price,
          staff: selected.staffName,
          when: `${selected.dayLabel}, ${selected.startLabel} to ${selected.endLabel}`,
          status: selected.status,
          deposit: selected.deposit,
          depositLabel: selected.depositLabel,
        }}
        actions={
          <BookingActions
            key={`${selected.id}-${selected.status}`}
            slug={props.slug}
            booking={selected}
            href={`${props.base}/bookings/${selected.id}`}
            memberRole={memberRole}
            nowMs={props.nowMs}
            windowHours={props.windowHours}
            onDone={(message) => {
              toast("success", message);
              router.refresh();
            }}
            onFailed={(message) => {
              toast("error", message);
              router.refresh();
            }}
          />
        }
      />
    ) : panel?.kind === "new" ? (
      <NewBookingForm
        key={`${panel.slot.staffId}-${panel.slot.date}-${panel.slot.minute}`}
        slug={props.slug}
        slot={panel.slot}
        staff={people}
        services={props.services}
        dates={dates.length > 0 ? dates : [today]}
        startMin={view.startMin}
        endMin={view.endMin}
        onBooked={(id, message) => {
          toast("success", message);
          setPanel({ kind: "booking", id });
          router.refresh();
        }}
      />
    ) : null;

  const open = body !== null;

  return (
    <div className={cn("flex min-h-0 flex-1", open && wide && "gap-0")}>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-3 border-b border-rule px-4 py-3 md:px-8">
          {props.toolbar}
          {memberRole === "owner" || ownStaffId ? (
            <Button
              size="sm"
              variant="primary"
              icon={Plus}
              className="ml-auto"
              onClick={() => openNew()}
            >
              New booking
            </Button>
          ) : null}
        </div>
        {view.legend.length > 0 && props.mode === "grid" ? (
          <ul
            aria-label="Staff colors"
            className="flex flex-wrap gap-x-4 gap-y-1 border-b border-rule px-4 py-2 text-sm md:px-8"
          >
            {view.legend.map((p) => (
              <li key={p.id} className="flex items-center gap-2">
                <StaffSwatch color={p.color} />
                {p.name}
              </li>
            ))}
          </ul>
        ) : null}
        {props.mode === "list" ? (
          <CalendarList
            bookings={all}
            week={view.kind === "week"}
            selectedId={selected?.id ?? null}
            onSelect={(b) => setPanel({ kind: "booking", id: b.id })}
          />
        ) : (
          <div
            ref={scroller}
            role="region"
            aria-label={props.label}
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- scrollable, so keyboard users can scroll it
            tabIndex={0}
            className="relative min-h-0 flex-1 overflow-auto"
          >
            <CalendarGrid
              view={view}
              label={props.label}
              selectedId={selected?.id ?? null}
              onSelect={(b) => setPanel({ kind: "booking", id: b.id })}
              onEmpty={(c, minute) =>
                openNew({ staffId: c.staffId ?? undefined, date: c.date, minute })
              }
              canCreate={canCreate}
              earliestMin={earliestMin}
            />
          </div>
        )}
      </div>
      {open && wide ? (
        <aside
          aria-label={panelTitle}
          className="sticky top-0 flex max-h-dvh w-[400px] shrink-0 flex-col overflow-y-auto border-l border-rule bg-paper-raised shadow-2"
        >
          <div className="flex items-center justify-between gap-4 border-b border-rule px-6 py-4">
            <h2 className="font-display text-lg">{panelTitle}</h2>
            <button
              type="button"
              onClick={close}
              className="flex size-10 items-center justify-center rounded-md text-ink-muted hover:bg-paper-sunk hover:text-ink focus-visible:focus-ring"
            >
              <Icon icon={X} label="Close panel" size={20} />
            </button>
          </div>
          <div className="p-6">{body}</div>
        </aside>
      ) : null}
      {!wide ? (
        <SidePanel open={open} onOpenChange={(o) => (o ? null : close())} title={panelTitle}>
          {body}
        </SidePanel>
      ) : null}
    </div>
  );
}

/** The same bookings as a table (DESIGN.md section 11: the list view toggle). */
function CalendarList({
  bookings,
  week,
  selectedId,
  onSelect,
}: {
  bookings: CalBooking[];
  week: boolean;
  selectedId: string | null;
  onSelect: (b: CalBooking) => void;
}) {
  const sorted = [...bookings].sort((a, b) => a.startIso.localeCompare(b.startIso));
  if (sorted.length === 0) {
    return <p className="px-4 py-10 text-ink-muted md:px-8">No bookings in this view.</p>;
  }
  return (
    <div className="px-4 py-6 md:px-8">
      <TableFrame label="Bookings in this view">
        <Table className="min-w-[720px]">
          <THead>
            <tr>
              {week ? <Th>Day</Th> : null}
              <Th>Time</Th>
              <Th>Client</Th>
              <Th>Service</Th>
              <Th>Staff</Th>
              <Th>Status</Th>
              <Th>Deposit</Th>
            </tr>
          </THead>
          <TBody>
            {sorted.map((b) => (
              <Tr key={b.id} selected={b.id === selectedId}>
                {week ? <Td>{b.dayLabel}</Td> : null}
                <Td className="whitespace-nowrap">
                  {b.startLabel} to {b.endLabel}
                </Td>
                <Td>
                  <button
                    type="button"
                    onClick={() => onSelect(b)}
                    className="text-left font-medium underline-offset-4 hover:underline focus-visible:focus-ring"
                  >
                    {b.client}
                  </button>
                </Td>
                <Td>{b.service}</Td>
                <Td>
                  <span className="flex items-center gap-2">
                    <StaffSwatch color={b.staffColor} />
                    {b.staffName}
                  </span>
                </Td>
                <Td>
                  <BookingStatusBadge status={b.status} />
                </Td>
                <Td>
                  <DepositBadge status={b.deposit} />
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      </TableFrame>
    </div>
  );
}
