import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "./icon";
import { TriangleAlert } from "./icons";

export type FieldIds = { control: string; hint?: string; error?: string };

export function fieldIds(id: string, hint?: ReactNode, error?: ReactNode): FieldIds {
  return {
    control: id,
    hint: hint ? `${id}-hint` : undefined,
    error: error ? `${id}-error` : undefined,
  };
}

export function describedBy(ids: FieldIds): string | undefined {
  return [ids.error, ids.hint].filter(Boolean).join(" ") || undefined;
}

type FieldProps = {
  ids: FieldIds;
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  /** Extra content on the label row's right edge, e.g. a character counter. */
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
};

/** Label above, control, then error (with icon) and hint below. */
export function Field({
  ids,
  label,
  hint,
  error,
  required,
  aside,
  className,
  children,
}: FieldProps) {
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex items-baseline justify-between gap-4">
        <label htmlFor={ids.control} className="text-sm font-medium text-ink">
          {label}
          {required ? (
            // The asterisk is the only mark on a form (DESIGN.md section 3).
            <span className="ml-1 text-mark" aria-hidden="true">
              *
            </span>
          ) : null}
          {required ? <span className="sr-only"> (required)</span> : null}
        </label>
        {aside}
      </div>
      {children}
      {error ? (
        <p id={ids.error} className="flex items-start gap-1 text-sm text-error">
          <span className="flex h-5 shrink-0 items-center">
            <Icon icon={TriangleAlert} />
          </span>
          <span>{error}</span>
        </p>
      ) : null}
      {hint ? (
        <p id={ids.hint} className="text-sm text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Read-only is keyed off the attribute: CSS :read-only also matches selects and disabled inputs.
 * Shared look for text-like controls. The border is --border-input (3:1), never --rule. */
export const controlClasses =
  "w-full min-h-12 rounded-sm border border-border-input bg-paper-raised px-3 text-base text-ink " +
  "placeholder:text-ink-muted hover:border-ink data-[preview=hover]:border-ink " +
  "focus-visible:border-accent data-[preview=focus]:focus-ring data-[preview=focus]:border-accent " +
  "aria-invalid:border-error aria-invalid:hover:border-error " +
  "disabled:cursor-not-allowed disabled:border-rule disabled:bg-paper disabled:text-ink-faint " +
  "[&[readonly]]:border-dashed [&[readonly]]:bg-paper [&[readonly]]:hover:border-border-input";
