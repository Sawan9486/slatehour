"use client";

import { Fragment, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/cn";
import type { PickerDay, PickerSlot, PickerStaff } from "@/lib/public/time-picker";
import { clockOf, dayOf, longDateOf, shortDateOf, wallOf } from "@/lib/public/slot-format";
import { zoneName } from "@/lib/public/zone";
import { DateStrip, type StripDay } from "./date-strip";
import { SlotGrid, type Slot } from "./slot-grid";
import { ANYONE, StaffChooser } from "./staff-chooser";
import { takenStarts } from "./taken-times";
import { keepTail } from "@/components/ui/keep";

export type TimePickerProps = {
  slug: string;
  serviceId: string;
  tenantZone: string;
  /** "Central Time (Austin)". */
  tenantZoneLabel: string;
  staff: PickerStaff[];
  staffWithoutTimes: string[];
  days: PickerDay[];
  initialSlots: PickerSlot[];
  /** Pre-select after "Change time" from the details step. */
  initialStaffId?: string;
  initialStart?: string;
  /** Where Continue goes (default the details step); the choice is added as query fields. */
  continuePath?: string;
  /** Answers already computed on the server for some staff choices (reschedule: own person). */
  seed?: Record<string, PickerSlot[]>;
};

// While another staff member's times load, the strip keeps the last answer's days (so the
// selected day keeps its tab stop) and the grid shows a skeleton.
const noSubscribe = () => () => {};

type Load =
  | { state: "ready"; slots: PickerSlot[] }
  | { state: "loading"; previous: PickerSlot[] }
  | { state: "error"; previous: PickerSlot[] };

/**
 * Staff chooser, 14-day strip, then that day's times grouped Morning / Afternoon / Evening. Days
 * are the business's days; times show in its zone, or in the visitor's if they ask (PRD F20).
 * Continue goes to the details step with the start and the staff choice in the URL.
 */
export function TimePicker(props: TimePickerProps) {
  const { slug, serviceId, tenantZone, days } = props;
  const [staffId, setStaffId] = useState(props.initialStaffId ?? ANYONE);
  // The staff choice before the current one: its days stay on the strip while the next load.
  const [previousStaffId, setPreviousStaffId] = useState(ANYONE);
  const [cache, setCache] = useState<Record<string, PickerSlot[]>>({
    ...props.seed,
    [ANYONE]: props.initialSlots,
  });
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const [start, setStart] = useState<string | undefined>(props.initialStart);
  const [showLocal, setShowLocal] = useState(false);
  const mounted = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );

  // The visitor's own zone, once in the browser; null when it reads the same as the business's.
  const browserZone = useMemo(() => {
    if (!mounted) return null;
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone && zone !== tenantZone && zoneName(zone) !== zoneName(tenantZone) ? zone : null;
  }, [mounted, tenantZone]);

  // Times this tab was told were just taken can't be chosen, whatever a cached answer says.
  const hidden = useMemo(
    () => (mounted ? takenStarts(slug, serviceId, staffId) : new Set<string>()),
    [mounted, slug, serviceId, staffId],
  );

  const load = useMemo<Load>(() => {
    const current = cache[staffId];
    if (current) return { state: "ready", slots: current };
    return {
      state: failed[staffId] ? "error" : "loading",
      previous: cache[previousStaffId] ?? [],
    };
  }, [cache, failed, staffId, previousStaffId]);

  useEffect(() => {
    if (cache[staffId] || failed[staffId]) return;
    let live = true;
    const query = new URLSearchParams({
      serviceId,
      staffId,
      from: days[0]!.iso,
      to: days[days.length - 1]!.iso,
    });
    fetch(`/api/t/${slug}/availability?${query}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((body: { slots: PickerSlot[] }) => {
        if (live) setCache((c) => ({ ...c, [staffId]: body.slots }));
      })
      .catch(() => {
        if (live) setFailed((f) => ({ ...f, [staffId]: true }));
      });
    return () => {
      live = false;
    };
  }, [staffId, cache, failed, days, serviceId, slug]);

  const displayZone = showLocal && browserZone ? browserZone : tenantZone;
  const listed = load.state === "ready" ? load.slots : load.previous;
  const isTaken = (s: PickerSlot) => hidden.has(new Date(s.start).toISOString());
  const slots = useMemo(
    () => listed.filter((s) => !hidden.has(new Date(s.start).toISOString())),
    [listed, hidden],
  );
  const byDay = useMemo(() => {
    const map = new Map<string, PickerSlot[]>();
    for (const s of slots) {
      const key = dayOf(s.start, tenantZone);
      const list = map.get(key);
      if (list) list.push(s);
      else map.set(key, [s]);
    }
    return map;
  }, [slots, tenantZone]);

  const firstOpen = days.find((d) => byDay.has(d.iso))?.iso;
  const [chosenDay, setChosenDay] = useState<string | undefined>(
    props.initialStart ? dayOf(props.initialStart, tenantZone) : undefined,
  );
  const day = chosenDay && byDay.has(chosenDay) ? chosenDay : firstOpen;
  // By the moment, not the text: the page writes a start in UTC, the availability answer with the
  // business's offset, and a time tapped early can meet the other list.
  const selected = start && slots.find((s) => Date.parse(s.start) === Date.parse(start))?.start;

  const strip: StripDay[] = days.map((d) => ({
    ...d,
    state: byDay.has(d.iso) ? "open" : "no-times",
  }));

  // With the taken ones: they are known only in the browser, and taking them out would move the rest.
  const daySlots = day ? listed.filter((s) => dayOf(s.start, tenantZone) === day) : [];
  // One grid per date in the zone shown: seen from India, a salon's afternoon is already the next
  // day there, and one working day can fall on two dates.
  const dates: { iso: string; label: string; slots: Slot[]; starts: Map<string, string> }[] = [];
  for (const s of daySlots) {
    const iso = dayOf(s.start, displayZone);
    let on = dates.find((d) => d.iso === iso);
    if (!on) {
      on = { iso, label: longDateOf(s.start, displayZone), slots: [], starts: new Map() };
      dates.push(on);
    }
    const time = wallOf(s.start, displayZone);
    if (on.starts.has(time)) continue; // a repeated wall time when the clocks change: first only
    on.starts.set(time, s.start);
    on.slots.push({
      time,
      label: clockOf(s.start, displayZone),
      staffName: s.staffName,
      staffInitial: props.staff.find((p) => p.id === s.staffId)?.initial,
      gone: isTaken(s),
    });
  }
  const displayZoneName = showLocal && browserZone ? zoneName(browserZone) : props.tenantZoneLabel;

  const continueHref = selected
    ? `${props.continuePath ?? `/b/${slug}/details`}?${new URLSearchParams({
        serviceId,
        staffId,
        start: selected,
        ...(showLocal && browserZone ? { tz: browserZone } : {}),
      })}`
    : undefined;
  const chosenLabel = selected
    ? `${shortDateOf(selected, displayZone)}, ${clockOf(selected, displayZone)}`
    : null;

  return (
    <div className="flex flex-col gap-8 pb-28 md:pb-0">
      <StaffChooser
        staff={props.staff.map((p) => ({
          id: p.id,
          name: p.name,
          initial: p.initial,
          credentials: p.credentials ?? undefined,
          disabled: props.staffWithoutTimes.includes(p.id),
        }))}
        defaultValue={staffId}
        onChange={(id) => {
          setPreviousStaffId(cache[staffId] ? staffId : previousStaffId);
          setFailed((f) => ({ ...f, [id]: false }));
          setStaffId(id);
          setStart(undefined);
        }}
      />

      <div className="flex flex-col gap-2">
        <DateStrip
          days={strip}
          value={day ?? ""}
          onChange={(iso) => {
            setChosenDay(iso);
            setStart(undefined);
          }}
        />
        {/* The visitor's own zone is known only in the browser. Its button has its place from the
            start, so the times below never move under a finger. */}
        <div className="flex flex-col text-sm text-ink-muted md:min-h-10 md:flex-row md:flex-wrap md:items-center md:gap-x-2">
          <p>
            <span>Times in {displayZoneName}.</span>
            {showLocal && browserZone ? (
              <span> The days above are in {props.tenantZoneLabel}.</span>
            ) : null}
          </p>
          <div className="-mb-4 min-h-12 md:mb-0 md:min-h-0">
            {browserZone ? (
              <button
                type="button"
                onClick={() => setShowLocal((v) => !v)}
                className="min-h-12 text-left text-accent underline underline-offset-4 hover:text-accent-deep md:min-h-10"
              >
                {showLocal
                  ? `Show in ${props.tenantZoneLabel}`
                  : `Show in ${zoneName(browserZone)}?`}
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <section aria-labelledby="times-heading" className="flex flex-col gap-4">
        <h2 id="times-heading" className="font-display text-xl">
          {load.state === "ready" && dates[0] ? keepTail(dates[0].label) : "Times"}
        </h2>
        {load.state === "loading" ? (
          <div
            role="status"
            aria-label="Loading times"
            className="grid grid-cols-3 gap-2 sm:grid-cols-4"
          >
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : load.state === "error" ? (
          <div role="alert" className="flex flex-col items-start gap-3">
            <p>We couldn&apos;t load the times just now.</p>
            <Button
              variant="secondary"
              onClick={() => setFailed((f) => ({ ...f, [staffId]: false }))}
            >
              Try again
            </Button>
          </div>
        ) : dates.length === 0 ? (
          <p className="border-t border-rule py-4 text-ink-muted">
            No open times in the next two weeks
            {staffId === ANYONE ? "" : " with this person. Try “Anyone available”"}. Please call us
            to book further ahead.
          </p>
        ) : (
          dates.map((d, i) => (
            <Fragment key={d.iso}>
              {i > 0 ? <h2 className="mt-4 font-display text-xl">{keepTail(d.label)}</h2> : null}
              <SlotGrid
                idPrefix={i === 0 ? "slots" : `slots-${d.iso}`}
                slots={d.slots}
                dateLabel={d.label}
                zoneLabel={displayZoneName}
                value={
                  selected && d.iso === dayOf(selected, displayZone)
                    ? wallOf(selected, displayZone)
                    : undefined
                }
                onChange={(time) => setStart(d.starts.get(time))}
                showStaff={staffId === ANYONE}
              />
            </Fragment>
          ))
        )}
      </section>

      <div className="hidden md:block">
        <ContinueLink href={continueHref} />
      </div>

      {/* Mobile: the chosen time and Continue stay in reach at the foot of the screen. */}
      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-rule bg-paper-raised px-4 py-3 shadow-1 md:hidden">
        <div className="flex items-center gap-3">
          <p className="num min-w-0 flex-1 text-sm" aria-live="polite">
            {chosenLabel ?? <span className="text-ink-muted">Choose a time</span>}
          </p>
          <ContinueLink href={continueHref} />
        </div>
      </div>
    </div>
  );
}

function ContinueLink({ href }: { href: string | undefined }) {
  if (!href) {
    return (
      <span
        aria-disabled="true"
        className={cn(buttonClasses("primary", "md"), "cursor-not-allowed opacity-50")}
      >
        Continue
      </span>
    );
  }
  return (
    <a href={href} className={buttonClasses("primary", "md")}>
      Continue
    </a>
  );
}
