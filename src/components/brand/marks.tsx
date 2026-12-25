import type { SVGProps } from "react";

type MarkProps = SVGProps<SVGSVGElement> & {
  /** Accessible name. Without it the mark is decorative and hidden from assistive tech. */
  title?: string;
};

function a11y(title?: string) {
  return title ? { role: "img", "aria-label": title } : { "aria-hidden": true as const };
}

/** Slatehour: a dial with the first quarter-hour ruled off, like a tick in an appointment book. */
export function SlatehourMark({ title, ...props }: MarkProps) {
  return (
    <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" {...a11y(title)} {...props}>
      <circle cx="16" cy="16" r="13" strokeWidth="1.5" />
      <path d="M16 16V3a13 13 0 0 1 13 13Z" fill="currentColor" stroke="none" />
      <path d="M16 3v3M3 16h3M16 29v-3" strokeWidth="1.5" strokeLinecap="square" />
    </svg>
  );
}

/** Juniper Row: a sprig, one stem with paired needles and three berries. */
export function JuniperSprig({ title, ...props }: MarkProps) {
  return (
    <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" {...a11y(title)} {...props}>
      <path d="M9 29C13 21 17 13 24 4" strokeWidth="1.5" strokeLinecap="round" />
      <path
        d="M12 23l-4-2M13 23l1-5M15 18l-4-3M16 18l2-5M18 13l-3-4M19 13l3-3M21 9l-1-4"
        strokeWidth="1.25"
        strokeLinecap="round"
      />
      <circle cx="22" cy="17" r="2" fill="currentColor" stroke="none" />
      <circle cx="25.5" cy="14" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="24" cy="20.5" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Stonecrop: three flat stones stacked, smallest on top. */
export function StackedStone({ title, ...props }: MarkProps) {
  return (
    <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" {...a11y(title)} {...props}>
      <ellipse cx="16" cy="25" rx="12" ry="4" strokeWidth="1.5" />
      <ellipse cx="15" cy="16.5" rx="8.5" ry="3.5" strokeWidth="1.5" />
      <ellipse cx="17" cy="9" rx="5" ry="2.75" fill="currentColor" stroke="none" />
    </svg>
  );
}
