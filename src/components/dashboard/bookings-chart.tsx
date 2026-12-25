// Bookings per day as plain SVG bars (PRD F15.4, DESIGN.md section 7): one series, so no legend;
// bars in the chart blue with today's in the primary; a quiet grid. Bars are placed in percentages so the
// chart fills any width without stretching its text, which sits in HTML around it. Each day has
// a full-height hover target with its number, and the same numbers are in a table below.

import { cn } from "@/lib/cn";
import type { LocalDate } from "@/lib/dates";

const PLOT_H = 160;
const R = 4;

/** 0, then a round top: 1, 2, 5, 10, 20, 50 … at or above the highest day. */
export function chartTop(max: number): number {
  if (max <= 4) return 4;
  const step = 10 ** Math.floor(Math.log10(max));
  for (const m of [1, 2, 4, 5, 10]) if (m * step >= max) return m * step;
  return 10 * step;
}

export type ChartDay = { date: LocalDate; bookings: number; label: string; tick: string };

export function BookingsChart({
  days,
  today,
  caption,
}: {
  days: ChartDay[];
  today: LocalDate;
  caption: string;
}) {
  const top = chartTop(Math.max(0, ...days.map((d) => d.bookings)));
  const n = days.length;
  const slot = 100 / n;
  // Share of each slot left empty: thin bars for a week, tighter for long periods.
  const gap = n <= 14 ? 0.6 : n > 60 ? 0.15 : 0.3;
  const every = Math.max(1, Math.ceil(n / 7)); // at most about seven date labels
  const total = days.reduce((s, d) => s + d.bookings, 0);

  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="text-sm font-medium">{caption}</figcaption>
      <div className="flex gap-2">
        <div
          aria-hidden="true"
          className="num relative w-8 shrink-0 text-right text-xs text-ink-muted"
          style={{ height: PLOT_H }}
        >
          <span className="absolute top-0 right-0 -translate-y-1/2">{top}</span>
          <span className="absolute top-1/2 right-0 -translate-y-1/2">{top / 2}</span>
          <span className="absolute bottom-0 right-0 translate-y-1/2">0</span>
        </div>
        <div className="min-w-0 flex-1">
          <svg
            width="100%"
            height={PLOT_H}
            role="img"
            aria-label={`${caption}: ${total} in all. The numbers for each day are in the table below.`}
            className="block overflow-visible"
          >
            <defs>
              <clipPath id="bookings-plot">
                <rect x="0" y="0" width="100%" height={PLOT_H} />
              </clipPath>
            </defs>
            {[0, 0.5].map((f) => (
              <line
                key={f}
                x1="0"
                x2="100%"
                y1={PLOT_H * f + 0.5}
                y2={PLOT_H * f + 0.5}
                className="stroke-rule"
                strokeWidth="1"
              />
            ))}
            <g clipPath="url(#bookings-plot)">
              {days.map((d, i) => {
                const h = top === 0 ? 0 : (d.bookings / top) * PLOT_H;
                return (
                  <g key={d.date} className="group">
                    <title>{`${d.label}${d.date === today ? ", today" : ""}: ${d.bookings} ${d.bookings === 1 ? "booking" : "bookings"}`}</title>
                    {/* The hover target: the whole day's column, wider than the bar. */}
                    <rect
                      x={`${i * slot}%`}
                      width={`${slot}%`}
                      y="0"
                      height={PLOT_H}
                      className="fill-transparent"
                    />
                    {h > 0 ? (
                      <rect
                        x={`${i * slot + (slot * gap) / 2}%`}
                        width={`${slot * (1 - gap)}%`}
                        // Taller by the radius and clipped at the baseline: only the top is rounded.
                        y={PLOT_H - h}
                        height={h + R}
                        rx={R}
                        className={cn(
                          d.date === today ? "fill-primary" : "fill-chart",
                          "group-hover:fill-ink",
                        )}
                      />
                    ) : null}
                  </g>
                );
              })}
            </g>
            <line
              x1="0"
              x2="100%"
              y1={PLOT_H - 0.5}
              y2={PLOT_H - 0.5}
              className="stroke-ink-faint"
              strokeWidth="1"
            />
          </svg>
          <div aria-hidden="true" className="num relative mt-1 h-4 text-xs text-ink-muted">
            {days.map((d, i) =>
              i % every === 0 ? (
                <span
                  key={d.date}
                  className="absolute -translate-x-1/2 whitespace-nowrap"
                  style={{ left: `${(i + 0.5) * slot}%` }}
                >
                  {d.tick}
                </span>
              ) : null,
            )}
          </div>
        </div>
      </div>
      <details className="text-sm">
        <summary className="inline-flex min-h-12 cursor-pointer items-center text-accent focus-visible:focus-ring md:min-h-10">
          Show as a table
        </summary>
        <table className="num mt-2 w-full max-w-[360px] text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-rule text-left text-xs text-ink-muted">
              <th scope="col" className="py-1 font-medium">
                Day
              </th>
              <th scope="col" className="py-1 text-right font-medium">
                Bookings
              </th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.date} className="border-b border-rule">
                <td className="py-1">
                  {d.label}
                  {d.date === today ? ", today" : null}
                </td>
                <td className="py-1 text-right">{d.bookings}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
