"use client";

// The calendar's grid (DESIGN.md section 7, PRD F13): a printed time column and one column per
// staff member (day) or per day (week), quarter-hour rules in --rule and hour rules in
// --border-input, working time on --paper-raised and the rest on --paper-sunk, breaks hatched,
// time off sunk with a label, buffers in a fine hatch, booking blocks in their person's colour with
// the status as an icon or a word, and the now line in the mark colour with its time. Positions are wall-clock minutes from the server.

import { useState, type MouseEvent } from "react";
import { cn } from "@/lib/cn";
import { bookingStatus, type BookingStatus } from "@/components/ui/badge";
import { Icon, type IconComponent } from "@/components/ui/icon";
import { Check, Clock, UserX, X } from "@/components/ui/icons";
import { fromMinutes, formatClock } from "@/lib/clock";
import type { CalBooking, CalColumn, CalView } from "@/lib/dashboard/calendar";
import { staffBlock, StaffSwatch } from "./staff-color";

/** Pixels per 15-minute row. An hour is 64px. */
export const ROW_PX = 16;
const px = (min: number) => (min / 15) * ROW_PX;

/** Statuses that need noticing carry an icon, with the word wherever there is room. */
const statusIcon: Partial<Record<BookingStatus, IconComponent>> = {
  pending_payment: Clock,
  completed: Check,
  no_show: UserX,
  canceled: X,
};

/** 870 -> "2:30": a block's times, whose half of the day the time column already shows. */
const shortClock = (min: number) => formatClock(fromMinutes(min)).replace(/\s?[AP]M$/, "");

/** "9 AM", "12 PM". */
const hourLabel = (min: number) => formatClock(fromMinutes(min)).replace(":00", "");

type GridProps = {
  view: CalView;
  /** Read by screen readers before the grid, e.g. "Tuesday, May 12, 2026". */
  label: string;
  selectedId?: string | null;
  onSelect?: (booking: CalBooking) => void;
  /** Empty working time was clicked: the column and the quarter-hour, as minutes. */
  onEmpty?: (column: CalColumn, minute: number) => void;
  /** Whether a column takes new bookings from a click (owner, or staff in their own column). */
  canCreate?: (column: CalColumn) => boolean;
  /** Minutes since midnight before which a click can't book (now, on today). */
  earliestMin?: (column: CalColumn) => number;
};

export function CalendarGrid({
  view,
  label,
  selectedId,
  onSelect,
  onEmpty,
  canCreate,
  earliestMin,
}: GridProps) {
  const { startMin, endMin } = view;
  const height = px(endMin - startMin);
  const rows = (endMin - startMin) / 15;
  const y = (min: number) => px(min - startMin);
  const nowY =
    view.nowMin !== null && view.nowMin >= startMin && view.nowMin <= endMin
      ? y(view.nowMin)
      : null;
  const minCol = view.kind === "week" ? 112 : 152;

  return (
    <div className="flex flex-col">
      <p className="sr-only">{label}</p>
      <div
        data-start-min={startMin}
        className="grid min-w-min"
        style={{
          gridTemplateColumns: `56px repeat(${view.columns.length}, minmax(${minCol}px, 1fr))`,
        }}
      >
        {/* Header row: sticky so names stay in view while the day scrolls. */}
        <div className="sticky top-0 z-20 border-b border-border-input bg-paper" />
        {view.columns.map((c) => (
          <ColumnHead key={c.id} column={c} kind={view.kind} />
        ))}

        {/* Time column */}
        <div className="relative" style={{ height }} aria-hidden="true">
          {Array.from({ length: (endMin - startMin) / 60 }, (_, i) => {
            const min = startMin + i * 60;
            // The now label takes the place of an hour label it would cover.
            if (view.nowMin !== null && Math.abs(view.nowMin - min) < 15) return null;
            return (
              <span
                key={i}
                className={cn(
                  "num absolute right-2 text-xs font-medium text-ink-muted",
                  i === 0 ? "translate-y-1" : "-translate-y-2",
                )}
                style={{ top: px(i * 60) }}
              >
                {hourLabel(min)}
              </span>
            );
          })}
          {nowY !== null ? (
            <span
              className="num absolute right-1 z-10 -translate-y-1/2 bg-paper px-1 text-xs font-medium text-mark"
              style={{ top: nowY }}
            >
              {view.nowLabel?.replace(/\s?[AP]M$/, "")}
            </span>
          ) : null}
        </div>

        {view.columns.map((c) => (
          <Column
            key={c.id}
            column={c}
            kind={view.kind}
            rows={rows}
            height={height}
            y={y}
            startMin={startMin}
            endMin={endMin}
            nowY={c.isToday ? nowY : null}
            selectedId={selectedId}
            onSelect={onSelect}
            onEmpty={canCreate?.(c) ? onEmpty : undefined}
            earliestMin={earliestMin?.(c) ?? 0}
          />
        ))}
      </div>
      {view.nowLabel ? <p className="sr-only">Current time {view.nowLabel}</p> : null}
    </div>
  );
}

function ColumnHead({ column: c, kind }: { column: CalColumn; kind: CalView["kind"] }) {
  const count = c.count === 1 ? "1 booking" : `${c.count} bookings`;
  if (kind === "week") {
    return (
      <div
        className={cn(
          "sticky top-0 z-20 flex items-baseline gap-2 border-b border-l border-border-input border-l-rule bg-paper px-3 pt-3 pb-2",
        )}
      >
        {c.isToday ? (
          // The ribbon marker for today, as on the booking page's date strip.
          <span aria-hidden="true" className="absolute top-0 left-3 h-2 w-2 bg-mark" />
        ) : null}
        <span className="small-caps text-xs font-medium text-ink-muted">{c.weekday}</span>
        <span className={cn("num font-display text-lg", c.isToday && "text-mark")}>
          {c.dayOfMonth}
        </span>
        {c.isToday ? <span className="sr-only">, today</span> : null}
        <span className="num ml-auto text-xs text-ink-muted">
          {c.count > 0 ? c.count : null}
          <span className="sr-only">
            {c.count > 0 ? ` ${c.count === 1 ? "booking" : "bookings"}` : ""}
          </span>
        </span>
      </div>
    );
  }
  return (
    <div className="sticky top-0 z-20 flex flex-col border-b border-l border-border-input border-l-rule bg-paper px-3 pt-2 pb-2">
      <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
        {c.staffColor === null ? null : <StaffSwatch color={c.staffColor} />}
        <span className="truncate">{c.name}</span>
      </span>
      <span className="num text-xs text-ink-muted">
        {c.working.length === 0 && c.count === 0 ? "Not working" : count}
      </span>
    </div>
  );
}

function Column({
  column: c,
  kind,
  rows,
  height,
  y,
  startMin,
  endMin,
  nowY,
  selectedId,
  onSelect,
  onEmpty,
  earliestMin,
}: {
  column: CalColumn;
  kind: CalView["kind"];
  rows: number;
  height: number;
  y: (min: number) => number;
  startMin: number;
  endMin: number;
  nowY: number | null;
  selectedId?: string | null;
  onSelect?: (b: CalBooking) => void;
  onEmpty?: (c: CalColumn, minute: number) => void;
  earliestMin: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const span = (a: number, b: number) => px(Math.min(b, endMin) - Math.max(a, startMin));
  const top = (a: number) => y(Math.max(a, startMin));

  /** The empty quarter-hour under the pointer, or null where a click can't book. */
  function quarterAt(event: MouseEvent<HTMLDivElement>): number | null {
    if (!onEmpty || event.target !== event.currentTarget) return null;
    const rect = event.currentTarget.getBoundingClientRect();
    const minute = startMin + Math.floor((event.clientY - rect.top) / ROW_PX) * 15;
    const inHours = c.working.some((w) => minute >= w.startMin && minute < w.endMin);
    const blocked =
      c.breaks.some((b) => minute >= b.startMin && minute < b.endMin) ||
      c.timeOff.some((t) => minute >= t.startMin && minute < t.endMin) ||
      c.bookings.some(
        (b) => minute >= b.startMin - b.bufferBeforeMin && minute < b.endMin + b.bufferAfterMin,
      );
    return inHours && !blocked && minute >= earliestMin ? minute : null;
  }

  return (
    // Mouse only: the toolbar's "New booking" button is the keyboard way to the same form.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div
      className={cn(
        "relative border-l border-rule bg-paper-sunk",
        onEmpty && hover !== null && "cursor-pointer",
      )}
      style={{ height }}
      onPointerMove={(e) => setHover(quarterAt(e))}
      onPointerLeave={() => setHover(null)}
      onClick={(e) => {
        const minute = quarterAt(e);
        if (minute !== null) onEmpty?.(c, minute);
      }}
    >
      {c.working.map((w) => (
        <div
          key={w.startMin}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bg-paper-raised"
          style={{ top: top(w.startMin), height: span(w.startMin, w.endMin) }}
        />
      ))}
      {/* Rules: hour lines darker than quarter lines. */}
      {Array.from({ length: rows }, (_, r) => (
        <div
          key={r}
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-x-0 border-t",
            (startMin + r * 15) % 60 === 0 ? "border-border-input" : "border-rule",
          )}
          style={{ top: r * ROW_PX }}
        />
      ))}
      {c.breaks.map((b) => (
        <div
          key={b.startMin}
          className="hatch pointer-events-none absolute inset-x-0 flex items-start border-y border-rule bg-paper-raised px-2 pt-1"
          style={{ top: top(b.startMin), height: span(b.startMin, b.endMin) }}
        >
          <span className="truncate bg-paper-raised px-1 text-xs text-ink-muted">
            {b.label}
            <span className="sr-only">
              , {formatClock(fromMinutes(b.startMin))} to {formatClock(fromMinutes(b.endMin))}
            </span>
          </span>
        </div>
      ))}
      {c.timeOff.map((t) => (
        <div
          key={t.startMin}
          className="pointer-events-none absolute inset-x-0 flex items-start border-y border-border-input bg-paper-sunk px-3 pt-2"
          style={{ top: top(t.startMin), height: span(t.startMin, t.endMin) }}
        >
          <span className="text-xs font-medium text-ink-muted">Time off: {t.label}</span>
        </div>
      ))}
      {hover !== null ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-1 flex items-center border border-dashed border-primary px-2 text-xs font-medium text-primary"
          style={{ top: y(hover) + 1, height: ROW_PX * 2 - 2 }}
        >
          <span className="num">New at {formatClock(fromMinutes(hover))}</span>
        </div>
      ) : null}
      {c.bookings.map((b) => (
        <BookingBlock
          key={b.id}
          booking={b}
          kind={kind}
          top={y(b.startMin)}
          height={px(b.endMin - b.startMin)}
          selected={b.id === selectedId}
          onSelect={onSelect}
        />
      ))}
      {nowY !== null ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 z-10"
          style={{ top: nowY }}
        >
          <div className="border-t-2 border-mark" />
        </div>
      ) : null}
    </div>
  );
}

export function BookingBlock({
  booking: b,
  kind = "day",
  top,
  height,
  selected,
  onSelect,
}: {
  booking: CalBooking;
  kind?: CalView["kind"];
  top: number;
  height: number;
  selected?: boolean;
  onSelect?: (b: CalBooking) => void;
}) {
  const status = bookingStatus[b.status];
  const before = px(b.bufferBeforeMin);
  const after = px(b.bufferAfterMin);
  const width = 100 / b.lanes;
  const left = { left: `calc(${b.lane * width}% + 4px)`, width: `calc(${width}% - 8px)` };
  // Room for: time line (>= 60px), service line (>= 44px), else one line.
  // Three or more side by side (a week of everyone) leaves no room for words: the blocks become
  // an overview of the load, and each keeps its full name for screen readers and the panel.
  const bare = b.lanes >= 3;
  const narrow = b.lanes === 2;
  const roomy = height >= 60 && !narrow && !bare;
  const twoLines = height >= 44 && !bare;
  return (
    <>
      {before > 0 ? (
        <div
          aria-hidden="true"
          title="Buffer"
          className="hatch-fine pointer-events-none absolute opacity-70"
          style={{ ...left, top: top - before, height: before }}
        />
      ) : null}
      <button
        type="button"
        aria-pressed={selected ? true : false}
        onClick={() => onSelect?.(b)}
        className={cn(
          "group absolute z-[1] flex flex-col items-start overflow-hidden border border-l-3 border-rule px-2 text-left text-xs focus-visible:focus-ring",
          height >= 28 ? "py-1" : "justify-center py-0",
          staffBlock(b.staffColor),
          // An ink frame and a lift, on any staff colour; the person's edge stays.
          selected ? "z-[2] shadow-2 ring-2 ring-ink" : "hover:shadow-1",
        )}
        style={{ ...left, top: top + 1, height: height - 2 }}
      >
        {/* The name reads "10:00 AM to 11:00 AM, Client, Service, with Staff, Status" whatever
            the block's size; the visible lines below are a shortened copy of it. */}
        <span className="sr-only">
          {`${b.startLabel} to ${b.endLabel}, ${b.client}, ${b.service}, with ${b.staffName}, ${status.label}`}
        </span>
        <span
          aria-hidden="true"
          className={roomy ? "num max-w-full truncate whitespace-nowrap text-ink-muted" : "hidden"}
        >
          {shortClock(b.startMin)} to {shortClock(b.endMin)}
        </span>
        <span
          aria-hidden="true"
          className={cn(
            "max-w-full truncate font-medium text-ink",
            bare && "hidden",
            b.status === "no_show" && "line-through",
          )}
        >
          {b.client}
        </span>
        <span
          aria-hidden="true"
          className={twoLines ? "max-w-full truncate text-ink-muted" : "hidden"}
        >
          {b.service}
        </span>
        {kind === "week" && b.lanes > 1 && twoLines ? (
          <span aria-hidden="true" className="max-w-full truncate text-ink-muted">
            {b.staffName}
          </span>
        ) : null}
        <StatusTag status={b.status} words={b.lanes === 1 && twoLines} alone={b.lanes > 1} />
      </button>
      {after > 0 ? (
        <div
          aria-hidden="true"
          title="Buffer"
          className="hatch-fine pointer-events-none absolute opacity-70"
          style={{ ...left, top: top + height, height: after }}
        />
      ) : null}
    </>
  );
}

/**
 * The status in a block's corner (DESIGN.md section 11: never color alone; the block's color is
 * the person). Pending, completed, no-show and canceled always show: icon and word where there
 * is room, the icon by itself in short or shared blocks. Confirmed is the plain case, named on
 * hover and focus. The button's own name already says it to screen readers.
 */
function StatusTag({
  status,
  words,
  alone,
}: {
  status: BookingStatus;
  words: boolean;
  alone: boolean;
}) {
  const glyph = statusIcon[status];
  if (!glyph && alone) return null;
  return (
    <span
      aria-hidden="true"
      data-status={status}
      className={cn(
        "absolute top-1 right-1 items-center gap-1 rounded-sm bg-paper-raised px-1 font-medium",
        glyph ? "flex" : "hidden group-hover:flex group-focus-visible:flex",
        !words && glyph && "top-0 right-0 py-px",
        status === "pending_payment" && "text-warning",
        (status === "no_show" || status === "canceled") && "text-error",
        status === "completed" && "text-ink-muted",
      )}
    >
      {glyph ? <Icon icon={glyph} size={12} /> : null}
      {words || !glyph ? bookingStatus[status].label : null}
    </span>
  );
}
