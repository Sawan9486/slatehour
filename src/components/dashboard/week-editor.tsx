"use client";

// A week of working hours or breaks (PRD F4.1, F4.2): each day lists its ranges, with Add and
// Remove. The whole week saves at once; the server checks every range and that none overlap
// within a day (F4.4). Read-only for staff looking at their own hours.

import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { useEarly } from "@/components/early/use-early";
import { saveWeekAction, type SaveState } from "@/app/dashboard/[slug]/settings-actions";
import { Button } from "@/components/ui/button";
import { FormProblem } from "@/components/ui/form-problem";
import { Icon } from "@/components/ui/icon";
import { Plus, X } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { submitKeeping } from "./submit-keeping";
import { formatClock } from "@/lib/clock";
import { WEEKDAYS, type WeeklyRange } from "@/lib/dashboard/forms";

type Row = { key: number; weekday: number; start: string; end: string; label: string };

const timeClasses =
  "num min-h-12 w-[136px] rounded-sm border border-border-input bg-paper-raised px-2 text-base text-ink hover:border-ink focus-visible:border-accent focus-visible:focus-ring md:min-h-10 aria-invalid:border-error";

export function WeekEditor({
  slug,
  staffId,
  kind,
  ranges,
  editable,
}: {
  slug: string;
  staffId: string;
  kind: "hours" | "breaks";
  ranges: WeeklyRange[];
  editable: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [rows, setRows] = useState<Row[]>(() => ranges.map((r, i) => ({ key: i, ...r })));
  const [nextKey, setNextKey] = useState(ranges.length);
  const early = useEarly("form");
  const [state, action, pending] = useActionState<SaveState | null, FormData>(
    async (_prev, form) => {
      const r = await saveWeekAction(slug, staffId, kind, form);
      if (r.ok) {
        toast("success", r.message);
        router.refresh();
      }
      return r;
    },
    null,
  );
  const errors = state && !state.ok ? (state.fieldErrors ?? {}) : {};
  const most = kind === "hours" ? 3 : 4;
  const noun = kind === "hours" ? "hours" : "break";

  const add = (weekday: number) => {
    const day = rows.filter((r) => r.weekday === weekday);
    const last = day.at(-1);
    const start = kind === "hours" ? (last ? last.end : "09:00") : "13:00";
    const end = kind === "hours" ? (last ? "18:00" : "17:00") : "13:30";
    setRows([
      ...rows,
      { key: nextKey, weekday, start, end, label: kind === "breaks" ? "Lunch" : "" },
    ]);
    setNextKey(nextKey + 1);
  };
  const update = (key: number, patch: Partial<Row>) =>
    setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  if (!editable) {
    return (
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 text-sm">
        {WEEKDAYS.map(([day, name]) => {
          const today = rows.filter((r) => r.weekday === day);
          return (
            <div key={day} className="contents">
              <dt className="border-b border-rule py-2 text-ink-muted">{name}</dt>
              <dd className="num border-b border-rule py-2">
                {today.length
                  ? today.map((r) => `${formatClock(r.start)} to ${formatClock(r.end)}`).join(", ")
                  : kind === "hours"
                    ? "Off"
                    : "None"}
              </dd>
            </div>
          );
        })}
      </dl>
    );
  }

  return (
    <form {...early} onSubmit={submitKeeping(action)} className="flex flex-col gap-4" noValidate>
      {state && !state.ok ? <FormProblem on={state}>{state.message}</FormProblem> : null}
      <ul className="flex flex-col border-t border-rule">
        {WEEKDAYS.map(([day, name]) => {
          const today = rows.filter((r) => r.weekday === day);
          const dayError = errors[`day${day}`];
          return (
            <li key={day} className="grid gap-2 border-b border-rule py-3 sm:grid-cols-[104px_1fr]">
              <span className="pt-2 text-sm font-medium" id={`${kind}-day-${day}`}>
                {name}
              </span>
              <div className="flex flex-col gap-2">
                {today.length === 0 ? (
                  <p className="pt-2 text-sm text-ink-muted">
                    {kind === "hours" ? "Off" : "No breaks"}
                  </p>
                ) : null}
                {today.map((r, i) => {
                  const n = rows.indexOf(r);
                  const error = errors[`r${n}-start`] ?? errors[`r${n}-label`];
                  const which = `${name} ${noun} ${i + 1}`;
                  return (
                    <div key={r.key} className="flex flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name={`r${n}-day`} value={r.weekday} />
                        <label className="sr-only" htmlFor={`${kind}-${r.key}-start`}>
                          {which}, start
                        </label>
                        <input
                          id={`${kind}-${r.key}-start`}
                          name={`r${n}-start`}
                          type="time"
                          step={300}
                          value={r.start}
                          onChange={(e) => update(r.key, { start: e.currentTarget.value })}
                          aria-invalid={error ? true : undefined}
                          aria-describedby={error ? `${kind}-${r.key}-error` : undefined}
                          className={timeClasses}
                        />
                        <span className="text-sm text-ink-muted">to</span>
                        <label className="sr-only" htmlFor={`${kind}-${r.key}-end`}>
                          {which}, end
                        </label>
                        <input
                          id={`${kind}-${r.key}-end`}
                          name={`r${n}-end`}
                          type="time"
                          step={300}
                          value={r.end}
                          onChange={(e) => update(r.key, { end: e.currentTarget.value })}
                          aria-invalid={error ? true : undefined}
                          className={timeClasses}
                        />
                        {kind === "breaks" ? (
                          <>
                            <label className="sr-only" htmlFor={`${kind}-${r.key}-label`}>
                              {which}, label
                            </label>
                            <input
                              id={`${kind}-${r.key}-label`}
                              name={`r${n}-label`}
                              value={r.label}
                              maxLength={40}
                              placeholder="Label"
                              onChange={(e) => update(r.key, { label: e.currentTarget.value })}
                              className={`${timeClasses} w-[128px] font-sans`}
                            />
                          </>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => setRows(rows.filter((x) => x.key !== r.key))}
                          className="inline-flex min-h-12 min-w-12 items-center justify-center text-ink-muted hover:text-error focus-visible:focus-ring md:min-h-10 md:min-w-10"
                        >
                          <Icon icon={X} label={`Remove ${which}`} />
                        </button>
                      </div>
                      {error ? (
                        <p id={`${kind}-${r.key}-error`} className="text-sm text-error">
                          {error}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
                {dayError ? <p className="text-sm text-error">{dayError}</p> : null}
                {today.length < most ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="quiet"
                    icon={Plus}
                    className="self-start"
                    aria-describedby={`${kind}-day-${day}`}
                    onClick={() => add(day)}
                  >
                    {kind === "hours"
                      ? today.length
                        ? "Add a range"
                        : "Add hours"
                      : "Add a break"}
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={pending}>
          {kind === "hours" ? "Save hours" : "Save breaks"}
        </Button>
      </div>
    </form>
  );
}
