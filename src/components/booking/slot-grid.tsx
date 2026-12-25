"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { useRovingRadio } from "./use-roving-radio";

export type Slot = {
  /** Local wall-clock start, "HH:mm". */
  time: string;
  label: string;
  staffInitial?: string;
  staffName?: string;
  /** Taken since the list was made: struck through in its place, and not a choice. */
  gone?: boolean;
};

const PARTS = [
  { key: "morning", title: "Morning", test: (h: number) => h < 12 },
  { key: "afternoon", title: "Afternoon", test: (h: number) => h >= 12 && h < 17 },
  { key: "evening", title: "Evening", test: (h: number) => h >= 17 },
] as const;

/** How long a "just taken" slot stays (struck through, then fading) before it is removed. */
export const JUST_TAKEN_MS = 2000;

/**
 * Slot tickets grouped Morning / Afternoon / Evening, each group its own radiogroup.
 * 48px tall, 2px radius, 4 across (3 on mobile). Each accessible name carries the full date and zone.
 */
export function SlotGrid({
  slots,
  dateLabel,
  zoneLabel,
  value,
  onChange,
  showStaff = false,
  justTaken = [],
  idPrefix,
}: {
  slots: Slot[];
  dateLabel: string;
  zoneLabel: string;
  value?: string;
  onChange: (time: string) => void;
  showStaff?: boolean;
  /** Times someone else just booked: struck through, faded over 250ms, then removed after 2 s. */
  justTaken?: string[];
  idPrefix: string;
}) {
  const [removed, setRemoved] = useState<string[]>([]);
  useEffect(() => {
    if (justTaken.length === 0) return;
    const timer = setTimeout(() => setRemoved((r) => [...r, ...justTaken]), JUST_TAKEN_MS);
    return () => clearTimeout(timer);
  }, [justTaken]);

  const visible = slots.filter((s) => !removed.includes(s.time) || !justTaken.includes(s.time));

  return (
    <div className="flex flex-col gap-6">
      {PARTS.map((part) => {
        const partSlots = visible.filter((s) => part.test(Number(s.time.slice(0, 2))));
        if (partSlots.length === 0) return null;
        return (
          <PartGroup
            key={part.key}
            id={`${idPrefix}-${part.key}`}
            title={part.title}
            slots={partSlots}
            dateLabel={dateLabel}
            zoneLabel={zoneLabel}
            value={value}
            onChange={onChange}
            showStaff={showStaff}
            justTaken={justTaken}
          />
        );
      })}
    </div>
  );
}

function PartGroup({
  id,
  title,
  slots,
  dateLabel,
  zoneLabel,
  value,
  onChange,
  showStaff,
  justTaken,
}: {
  id: string;
  title: string;
  slots: Slot[];
  dateLabel: string;
  zoneLabel: string;
  value?: string;
  onChange: (time: string) => void;
  showStaff: boolean;
  justTaken: string[];
}) {
  const items = slots
    .filter((s) => !s.gone)
    .map((s) => ({ value: s.time, disabled: justTaken.includes(s.time) }));
  const { itemProps } = useRovingRadio(items, value, onChange, "when");
  return (
    <div className="flex flex-col gap-2">
      <h3 id={id} className="font-sans text-sm font-medium text-ink-muted">
        {title}
      </h3>
      <div role="radiogroup" aria-labelledby={id} className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {slots.map((s) => {
          if (s.gone) {
            return (
              <div
                key={s.time}
                aria-hidden="true"
                className="num flex h-12 items-center justify-center rounded-sm border border-rule text-md font-medium text-ink-muted line-through"
              >
                {s.label.replace(/ (AM|PM)$/, "")}
              </div>
            );
          }
          const taken = justTaken.includes(s.time);
          const checked = value === s.time && !taken;
          const name =
            `${dateLabel}, ${s.label} ${zoneLabel}` +
            (showStaff && s.staffName ? `, with ${s.staffName}` : "") +
            (taken ? ", just booked by someone else" : "");
          return (
            <div
              key={s.time}
              {...itemProps({ value: s.time, disabled: taken })}
              aria-label={name}
              className={cn(
                "relative flex h-12 cursor-pointer items-center justify-center gap-2 rounded-sm border select-none",
                "num text-md font-medium transition-colors duration-150 ease-out",
                checked
                  ? "border-accent bg-accent text-on-dark"
                  : "border-border-input bg-paper-raised text-ink hover:border-accent hover:bg-accent-wash",
                taken &&
                  "cursor-not-allowed border-rule text-ink-muted line-through hover:border-rule hover:bg-paper-raised " +
                    "animate-[fade-out_250ms_ease-out_1750ms_forwards]",
              )}
            >
              <span aria-hidden="true">{s.label.replace(/ (AM|PM)$/, "")}</span>
              <span aria-hidden="true" className="text-xs font-normal">
                {s.label.endsWith("AM") ? "am" : "pm"}
              </span>
              {showStaff && s.staffInitial ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute top-1 right-1 flex size-4 items-center justify-center text-xs font-normal",
                    checked ? "text-on-dark" : "text-ink-muted",
                  )}
                >
                  {s.staffInitial}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
