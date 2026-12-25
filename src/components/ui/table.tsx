import type { HTMLAttributes, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from "react";
import { cn } from "@/lib/cn";
import { Skeleton } from "./skeleton";

export type Density = "dense" | "comfortable";

/**
 * Scroll box for wide tables. Focusable and labelled so keyboard users can scroll it;
 * the page itself never scrolls sideways.
 */
export function TableFrame({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="region"
      aria-label={label}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable region must be reachable by keyboard
      tabIndex={0}
      className={cn("relative max-w-full overflow-x-auto border-y border-rule", className)}
    >
      {children}
    </div>
  );
}

export function Table({
  density = "dense",
  className,
  ...props
}: HTMLAttributes<HTMLTableElement> & { density?: Density }) {
  return (
    <table
      data-density={density}
      className={cn(
        "group/table num w-full border-collapse text-left",
        density === "dense" ? "text-sm" : "text-base",
        className,
      )}
      {...props}
    />
  );
}

export function THead(props: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className="sticky top-0 bg-paper-sunk" {...props} />;
}

export function TBody(props: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className="bg-paper-raised" {...props} />;
}

export function Tr({
  selected,
  className,
  ...props
}: HTMLAttributes<HTMLTableRowElement> & { selected?: boolean }) {
  return (
    <tr
      aria-selected={selected || undefined}
      className={cn(
        // A 3px left rule marks the selected row, like the booking blocks. Other rows keep a
        // transparent one so nothing shifts.
        "border-b border-rule last:border-b-0 hover:bg-paper",
        "[&>*:first-child]:border-l-3 [&>*:first-child]:border-l-transparent",
        selected && "bg-primary-wash hover:bg-primary-wash [&>*:first-child]:border-l-primary",
        className,
      )}
      {...props}
    />
  );
}

const cell =
  "px-3 group-data-[density=dense]/table:py-2 group-data-[density=comfortable]/table:py-3";

export function Th({
  className,
  numeric,
  ...props
}: ThHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return (
    <th
      scope="col"
      className={cn(
        cell,
        "text-xs font-medium whitespace-nowrap text-ink-muted",
        numeric && "text-right",
        className,
      )}
      {...props}
    />
  );
}

export function Td({
  className,
  numeric,
  ...props
}: TdHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return <td className={cn(cell, "align-top", numeric && "text-right", className)} {...props} />;
}

/** A full-width row holding an empty state. */
export function EmptyRow({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-3 py-8">
        {children}
      </td>
    </tr>
  );
}

/** Skeleton rows shaped like the real ones: one bar per column, widths varied. */
export function SkeletonRows({ rows = 4, columns }: { rows?: number; columns: number }) {
  const widths = ["w-16", "w-24", "w-32", "w-20", "w-12"];
  return (
    <>
      {Array.from({ length: rows }, (_, r) => (
        <tr key={r} className="border-b border-rule last:border-b-0" aria-hidden="true">
          {Array.from({ length: columns }, (_, c) => (
            <td key={c} className={cell}>
              <Skeleton className={cn("h-4", widths[(r + c) % widths.length])} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
