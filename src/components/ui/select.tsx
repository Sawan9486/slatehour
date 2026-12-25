import type { ReactNode, SelectHTMLAttributes } from "react";
import { cn } from "@/lib/cn";
import { controlClasses, describedBy, Field, fieldIds } from "./field";
import { Icon } from "./icon";
import { ChevronDown } from "./icons";
import type { PreviewState } from "./button";

export type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, "id"> & {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  options: Array<{ value: string; label: string; disabled?: boolean }>;
  preview?: Exclude<PreviewState, "pressed">;
};

/** A native select, restyled. Native keeps keyboard and screen reader behaviour for free. */
export function Select({
  id,
  label,
  hint,
  error,
  options,
  required,
  preview,
  className,
  ...props
}: SelectProps) {
  const ids = fieldIds(id, hint, error);
  return (
    <Field ids={ids} label={label} hint={hint} error={error} required={required}>
      <div className="relative">
        <select
          id={id}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(ids)}
          data-preview={preview}
          className={cn(controlClasses, "appearance-none pr-10", className)}
          {...props}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-ink-muted">
          <Icon icon={ChevronDown} />
        </span>
      </div>
    </Field>
  );
}
