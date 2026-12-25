import { contrastRatio, formatRatio } from "@/lib/contrast";
import { formatCents } from "@/lib/money";
import { Badge } from "@/components/ui/badge";
import { Table, TableFrame, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { tenants } from "@/lib/demo/fixtures";
import { Keep, keepTail } from "@/components/ui/keep";
import { Section, Sub } from "./section";
import { baseTokens as t, tenantTokens } from "./tokens.server";

const USES: Record<string, string> = {
  "--paper": "Page background, a cool white",
  "--paper-raised": "Panels, inputs, dashboard work surface",
  "--paper-sunk": "Table headers, selected calendar day, the email desk",
  "--rule": "Hairlines and quarter-hour lines. Decorative only",
  "--border-input": "Input and checkbox borders, hour lines",
  "--ink": "Body text and headings",
  "--ink-muted": "Secondary text, labels, helper text",
  "--ink-faint": "Disabled text, large placeholder numerals only",
  "--primary": "Primary on Slatehour pages: buttons, links, selected",
  "--primary-deep": "Primary hover and pressed",
  "--primary-wash": "Selected row, selected date background",
  "--mark": "Today ribbon, now line, the Slatehour mark, required asterisk. Coral, used sparingly",
  "--on-dark": "Text on primary, mark and tenant accents",
  "--success": "Confirmed, paid",
  "--success-wash": "Background for success badges",
  "--warning": "Pending payment, refund due, past due, inside the window",
  "--warning-wash": "Background for warning badges and notices",
  "--error": "No-show, canceled, failed payment, form errors",
  "--error-wash": "Background for error badges",
  "--info": "Neutral notices and badges, the demo strip",
  "--info-wash": "The demo strip only; info badges sit on --primary-wash",
  "--rail": "Dashboard side menu",
  "--rail-ink": "Side menu text and icons",
  "--rail-ink-current": "The current section, and the business name",
  "--rail-current": "Behind the current section; rules in the menu",
  "--rail-mark": "The current section's edge, and the focus ring in the menu",
  "--rail-error": "A failed sign-out in the menu",
  "--staff-1": "First person: booking edge and swatch",
  "--staff-1-wash": "First person: booking block",
  "--staff-2": "Second person",
  "--staff-2-wash": "Second person: booking block",
  "--staff-3": "Third person",
  "--staff-3-wash": "Third person: booking block",
  "--staff-4": "Fourth person",
  "--staff-4-wash": "Fourth person: booking block",
  "--staff-5": "Fifth person; the sixth starts again",
  "--staff-5-wash": "Fifth person: booking block",
  "--chart": "Bars; today or the current period uses --primary",
};

function Swatch({ name, value }: { name: string; value: string }) {
  return (
    <span
      aria-hidden="true"
      className="block size-8 rounded-sm border border-rule"
      // Inline var() only: the color itself lives in tokens.css.
      style={{ background: `var(--${name})` }}
      data-value={value}
    />
  );
}

const PAIRS: Array<{ fg: string; bg: string; min: number; what: string }> = [
  { fg: "--ink", bg: "--paper", min: 4.5, what: "Body text" },
  { fg: "--ink-muted", bg: "--paper", min: 4.5, what: "Secondary text" },
  { fg: "--ink-muted", bg: "--paper-sunk", min: 4.5, what: "Table header text, neutral badge" },
  { fg: "--border-input", bg: "--paper-raised", min: 3, what: "Input border (UI boundary)" },
  { fg: "--on-dark", bg: "--primary", min: 4.5, what: "Button label on primary" },
  { fg: "--success", bg: "--success-wash", min: 4.5, what: "Badge: confirmed, paid" },
  { fg: "--warning", bg: "--warning-wash", min: 4.5, what: "Badge: pending, refund due" },
  { fg: "--error", bg: "--error-wash", min: 4.5, what: "Badge: no-show, canceled" },
  { fg: "--info", bg: "--primary-wash", min: 4.5, what: "Badge: refunded, changed" },
  { fg: "--info", bg: "--info-wash", min: 4.5, what: "Demo strip" },
  { fg: "--rail-ink", bg: "--rail", min: 4.5, what: "Side menu text" },
  { fg: "--rail-ink-current", bg: "--rail-current", min: 4.5, what: "Side menu, current section" },
  { fg: "--rail-mark", bg: "--rail-current", min: 3, what: "Side menu focus ring and edge" },
  ...[1, 2, 3, 4, 5].map((n) => ({
    fg: `--staff-${n}`,
    bg: `--staff-${n}-wash`,
    min: 3,
    what: `Staff ${n}: booking edge`,
  })),
  { fg: "--chart", bg: "--paper", min: 3, what: "Chart bars" },
  { fg: "--rule", bg: "--paper", min: 0, what: "Hairline (decorative, no minimum)" },
];

export function PaletteSection() {
  return (
    <Section
      id="palette"
      note={
        <>
          Every color is a CSS variable in <code className="font-mono">tokens.css</code>. Ratios
          below are computed from those values with the WCAG formula, not copied from the docs. A
          lint check fails on any color literal anywhere else in{" "}
          <code className="font-mono">src/</code>.
        </>
      }
    >
      <div className="grid gap-12 xl:grid-cols-[3fr_2fr]">
        <TableFrame label="Color tokens">
          <Table density="dense">
            <THead>
              <tr>
                <Th>
                  <span className="sr-only">Swatch</span>
                </Th>
                <Th>Token</Th>
                <Th>Hex</Th>
                <Th numeric>On paper</Th>
                <Th>Use</Th>
              </tr>
            </THead>
            <TBody>
              {Object.entries(t).map(([name, value]) => (
                <Tr key={name}>
                  <Td>
                    <Swatch name={name} value={value} />
                  </Td>
                  <Td className="font-mono text-xs whitespace-nowrap">--{name}</Td>
                  <Td className="font-mono text-xs uppercase">{value}</Td>
                  <Td numeric>{formatRatio(contrastRatio(value, t.paper!))}</Td>
                  <Td className="min-w-32 text-ink-muted">{USES[`--${name}`]}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </TableFrame>

        <div className="flex min-w-0 flex-col gap-10">
          <Sub title="Pairs that carry meaning">
            <TableFrame label="Contrast of text pairs">
              <Table density="dense">
                <THead>
                  <tr>
                    <Th>Pair</Th>
                    <Th numeric>Ratio</Th>
                    <Th>Needs</Th>
                  </tr>
                </THead>
                <TBody>
                  {PAIRS.map((p) => {
                    const r = contrastRatio(t[p.fg.slice(2)]!, t[p.bg.slice(2)]!);
                    return (
                      <Tr key={`${p.fg}-${p.bg}`}>
                        <Td>
                          <span className="block">{p.what}</span>
                          <span className="font-mono text-xs text-ink-muted">
                            <span className="whitespace-nowrap">{p.fg}</span> on{" "}
                            <span className="whitespace-nowrap">{p.bg}</span>
                          </span>
                        </Td>
                        <Td numeric>{formatRatio(r)}</Td>
                        <Td>
                          {p.min === 0 ? (
                            <span className="text-ink-muted">None</span>
                          ) : (
                            <Badge tone={r >= p.min ? "success" : "error"}>
                              {r >= p.min ? "Passes" : "Fails"} {p.min}:1
                            </Badge>
                          )}
                        </Td>
                      </Tr>
                    );
                  })}
                </TBody>
              </Table>
            </TableFrame>
          </Sub>

          <Sub title="Tenant accents">
            <p className="mb-4 max-w-prose text-sm text-ink-muted">
              The only colors that change per tenant. Each replaces primary for buttons, the
              selected slot and links on its own pages.
            </p>
            <div className="flex flex-col gap-4">
              {(["juniper-row", "stonecrop"] as const).map((key) => {
                const tt = tenantTokens[key];
                const accent = tt["tenant-accent"]!;
                const wash = tt["tenant-wash"]!;
                return (
                  <div
                    key={key}
                    className={`${tenants[key].scopeClass} grid grid-cols-[1fr_1fr] border border-rule`}
                  >
                    <div className="flex flex-col gap-1 bg-accent p-4 text-on-dark">
                      <span className="text-sm font-medium">{tenants[key].name}</span>
                      <span className="font-mono text-xs uppercase">{accent}</span>
                      <span className="num text-xs">
                        Text on accent {formatRatio(contrastRatio(t["on-dark"]!, accent))}
                      </span>
                    </div>
                    <div className="flex flex-col gap-1 bg-accent-wash p-4">
                      <span className="text-sm font-medium text-accent">Wash</span>
                      <span className="font-mono text-xs uppercase">{wash}</span>
                      <span className="num text-xs">
                        Accent on paper {formatRatio(contrastRatio(accent, t.paper!))}, on wash{" "}
                        {formatRatio(contrastRatio(accent, wash))}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </Sub>
        </div>
      </div>
    </Section>
  );
}

const SCALE: Array<{
  token: string;
  size: string;
  font: string;
  sample: string;
  className: string;
}> = [
  {
    token: "text-xs",
    size: "12 / 16",
    font: "Public Sans 500",
    sample: "9:00 AM · Badges, table meta",
    className: "text-xs font-medium",
  },
  {
    token: "text-sm",
    size: "14 / 20",
    font: "Public Sans 400",
    sample: "Dashboard body and helper text",
    className: "text-sm",
  },
  {
    token: "text-base",
    size: "16 / 24",
    font: "Public Sans 400",
    sample: "Booking page body and form fields",
    className: "text-base",
  },
  {
    token: "text-md",
    size: "18 / 28",
    font: "Public Sans 500",
    sample: "Women's cut and style",
    className: "text-md font-medium",
  },
  {
    token: "text-lg",
    size: "22 / 28",
    font: "Newsreader 500",
    sample: "Tuesday, May 12",
    className: "font-display text-lg font-medium",
  },
  {
    token: "text-xl",
    size: "28 / 34",
    font: "Newsreader 500",
    sample: "Cut and style",
    className: "font-display text-xl font-medium",
  },
  {
    token: "text-2xl",
    size: "36 / 42",
    font: "Newsreader 400",
    sample: "Juniper Row Salon",
    className: "font-display text-2xl",
  },
  {
    token: "text-3xl",
    size: "48 / 54",
    font: "Newsreader 400",
    sample: "How it avoids double bookings",
    className: "font-display text-3xl",
  },
  {
    token: "text-4xl",
    // At 64px "appointment" alone fills a phone, so the line would end on "book." by itself
    // (the heading rule). Phones show the statement at 36px, as the home page will.
    size: "64 / 68, phones 36 / 42",
    font: "Newsreader 500 italic, the Canceled stamp only",
    sample: "An appointment book.",
    className: "font-stamp text-2xl sm:text-4xl",
  },
];

const PRICES = [8500, 4500, 11000, 5000, 12000, 16500, 24500];
const TIMES = ["9:00 AM", "10:15 AM", "11:30 AM", "1:45 PM", "4:00 PM", "11:15 AM", "7:00 PM"];

export function TypographySection() {
  return (
    <Section
      id="typography"
      note="Newsreader sets the tone; Public Sans does the work. Tabular figures on every time, price and count, so columns line up. Small caps only for calendar weekdays and the word Appointment."
    >
      <div className="grid gap-8 md:grid-cols-2">
        <div className="border-l-3 border-accent pl-6">
          <p className="font-display text-3xl">Newsreader</p>
          <p className="mt-2 text-sm text-ink-muted">Display. Variable, optical size 6 to 72.</p>
          <p className="mt-4 flex flex-wrap gap-x-6 gap-y-2 font-display text-lg">
            <span className="font-normal">Regular 400</span>
            <span className="font-medium">Medium 500</span>
            <span className="font-semibold">Semibold 600</span>
            <span className="font-stamp">Italic 500</span>
          </p>
        </div>
        <div className="border-l-3 border-rule pl-6">
          <p className="text-3xl font-medium">Public Sans</p>
          <p className="mt-2 text-sm text-ink-muted">UI and text. Variable.</p>
          <p className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-md">
            <span className="font-normal">Regular 400</span>
            <span className="font-medium">Medium 500</span>
            <span className="font-semibold">Semibold 600</span>
            <span className="font-bold">Bold 700</span>
          </p>
        </div>
      </div>

      <div className="mt-12 flex flex-col">
        {SCALE.map((s) => (
          <div
            key={s.token}
            className="grid gap-x-6 gap-y-1 border-b border-rule py-4 md:grid-cols-[120px_160px_1fr] md:items-baseline"
          >
            <span className="font-mono text-xs">{s.token}</span>
            <span className="num text-xs text-ink-muted">
              {s.size} · {s.font}
            </span>
            <span className={`min-w-0 break-words ${s.className}`}>{s.sample}</span>
          </div>
        ))}
      </div>

      <div className="mt-12 grid gap-8 sm:grid-cols-2">
        <Sub title="Tabular figures (tnum)">
          <FigureColumn tabular />
        </Sub>
        <Sub title="Proportional figures, for comparison">
          <FigureColumn tabular={false} />
        </Sub>
      </div>

      <div className="mt-12">
        <Sub title="Heading line breaks">
          <p className="max-w-prose text-sm text-ink-muted">
            Text of 24px and up never ends with one word alone on its last line, and never breaks
            inside a phrase. Headings balance their lines; <code>Keep</code> holds a written phrase
            together and <code>keepTail</code> the last two words of a name or a date.
          </p>
          <div className="mt-4 grid gap-6 sm:grid-cols-2">
            <div className="max-w-72 border-l-3 border-rule pl-4">
              <p className="font-display text-2xl">
                Cancel <Keep>this appointment?</Keep>
              </p>
              <p className="mt-1 font-mono text-xs text-ink-muted">Keep</p>
            </div>
            <div className="max-w-72 border-l-3 border-rule pl-4">
              <p className="font-display text-2xl">{keepTail("Stonecrop Physical Therapy")}</p>
              <p className="mt-1 font-mono text-xs text-ink-muted">keepTail</p>
            </div>
          </div>
        </Sub>
      </div>
    </Section>
  );
}

function FigureColumn({ tabular }: { tabular: boolean }) {
  return (
    <div
      className={`grid grid-cols-2 border-t border-rule text-md ${tabular ? "tabular-nums" : "proportional-nums"}`}
      data-figures={tabular ? "tabular" : "proportional"}
    >
      {PRICES.map((p, i) => (
        <div key={p} className="contents">
          <span className="border-b border-rule py-1 text-right">{formatCents(p)}</span>
          <span className="border-b border-rule py-1 pr-2 text-right">{TIMES[i]}</span>
        </div>
      ))}
    </div>
  );
}

const SPACES = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32];
const RADII = [
  { token: "--radius-0", px: "0", use: "Tables, calendar, confirmation card", cls: "rounded-0" },
  { token: "--radius-sm", px: "2px", use: "Slot tickets, badges, inputs", cls: "rounded-sm" },
  { token: "--radius-md", px: "4px", use: "Buttons, panels, dialogs", cls: "rounded-md" },
  { token: "--radius-lg", px: "8px", use: "Cover frame, popovers. The maximum", cls: "rounded-lg" },
];

export function SpaceSection() {
  return (
    <Section
      id="space"
      note="A 4px scale replaces Tailwind's spacing, so off-scale classes such as p-7 produce no CSS. Radius stops at 8px; there are no pills. Two shadow levels in the whole UI; everything else is a 1px rule."
    >
      <div className="grid gap-12 lg:grid-cols-[1fr_1fr]">
        <Sub title="Spacing scale">
          <ul className="flex flex-col gap-1">
            {SPACES.map((s) => (
              <li key={s} className="grid grid-cols-[40px_48px_1fr] items-center gap-3 text-xs">
                <span className="font-mono">{s}</span>
                <span className="num text-right text-ink-muted">{s * 4}px</span>
                <span className="block h-3 bg-ink-muted" style={{ width: `var(--space-${s})` }} />
              </li>
            ))}
          </ul>
        </Sub>
        <div className="flex flex-col gap-12">
          <Sub title="Radius">
            <ul className="grid grid-cols-2 gap-6 sm:grid-cols-4">
              {RADII.map((r) => (
                <li key={r.token} className="flex flex-col gap-2">
                  <span
                    className={`block size-16 border border-border-input bg-paper-raised ${r.cls}`}
                  />
                  <span className="font-mono text-xs">{r.token}</span>
                  <span className="num text-xs text-ink-muted">{r.px}</span>
                  <span className="text-xs text-ink-muted">{r.use}</span>
                </li>
              ))}
            </ul>
          </Sub>
          <Sub title="Shadows">
            <div className="grid gap-6 bg-paper-sunk p-6 sm:grid-cols-2">
              <div className="flex h-24 flex-col justify-end bg-paper-raised p-4 shadow-1">
                <span className="font-mono text-xs">--shadow-1</span>
                <span className="text-xs text-ink-muted">
                  Confirmation card, mobile action bar, the email sheet
                </span>
              </div>
              <div className="flex h-24 flex-col justify-end rounded-md bg-paper-raised p-4 shadow-2">
                <span className="font-mono text-xs">--shadow-2</span>
                <span className="text-xs text-ink-muted">Dialogs, popovers, the side panel</span>
              </div>
            </div>
          </Sub>
        </div>
      </div>
    </Section>
  );
}
