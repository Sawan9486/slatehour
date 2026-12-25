"use client";

import { cn } from "@/lib/cn";
import { useRovingRadio } from "./use-roving-radio";

export type StripDay = {
  iso: string;
  weekday: string;
  weekdayLong: string;
  day: number;
  monthLong: string;
  state: "open" | "no-times" | "past";
  today?: boolean;
};

/**
 * 14 days in a row that scrolls inside its own box on small screens. A radiogroup: arrows move
 * between days that have times; days without times stay visible but can't be chosen.
 */
export function DateStrip({
  days,
  value,
  onChange,
  label = "Choose a day",
}: {
  days: StripDay[];
  value: string;
  onChange: (iso: string) => void;
  label?: string;
}) {
  const { itemProps } = useRovingRadio(
    days.map((d) => ({ value: d.iso, disabled: d.state !== "open" })),
    value,
    onChange,
    // One name for days and times: a day tapped after a time drops the time, as it always does.
    "when",
  );
  return (
    <div className="-mx-4 overflow-x-auto px-4 pt-2 pb-2 sm:mx-0 sm:px-0">
      <div role="radiogroup" aria-label={label} className="flex min-w-max gap-1 md:min-w-0">
        {days.map((d) => {
          const checked = d.iso === value;
          const unavailable = d.state !== "open";
          const name = `${d.weekdayLong}, ${d.monthLong} ${d.day}${d.today ? ", today" : ""}${
            d.state === "no-times" ? ", no times" : d.state === "past" ? ", past" : ""
          }`;
          return (
            <div
              key={d.iso}
              {...itemProps({ value: d.iso, disabled: unavailable })}
              aria-label={name}
              className={cn(
                "relative flex h-20 w-12 shrink-0 cursor-pointer md:w-auto md:min-w-0 md:flex-1 flex-col items-center justify-center gap-1 rounded-sm border select-none",
                checked
                  ? "border-accent bg-accent text-on-dark"
                  : "border-transparent text-ink hover:border-border-input hover:bg-paper-raised",
                unavailable &&
                  "cursor-not-allowed text-ink-faint hover:border-transparent hover:bg-transparent",
                d.state === "no-times" && "line-through decoration-rule",
              )}
            >
              {d.today ? (
                // The ribbon marker for today: the mark strip at the top edge.
                <span
                  aria-hidden="true"
                  className="absolute -top-2 left-1/2 h-3 w-2 -translate-x-1/2 bg-mark"
                />
              ) : null}
              <span aria-hidden="true" className="small-caps text-xs font-medium">
                {d.weekday}
              </span>
              <span aria-hidden="true" className="num font-display text-xl leading-none">
                {d.day}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
