import type { InputHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { controlClasses, describedBy, Field, fieldIds } from "./field";
import type { PreviewState } from "./button";

export type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "prefix"> & {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  /** Fixed text before the value, e.g. "$". */
  prefix?: string;
  /** Fixed text after the value, e.g. "min". */
  suffix?: string;
  preview?: Exclude<PreviewState, "pressed">;
  fieldClassName?: string;
};

export function Input({
  id,
  label,
  hint,
  error,
  prefix,
  suffix,
  required,
  preview,
  className,
  fieldClassName,
  ...props
}: InputProps) {
  const ids = fieldIds(id, hint, error);
  const input = (
    <input
      id={id}
      required={required}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy(ids)}
      data-preview={preview}
      className={cn(controlClasses, "num", prefix && "pl-8", suffix && "pr-12", className)}
      {...props}
    />
  );
  return (
    <Field
      ids={ids}
      label={label}
      hint={hint}
      error={error}
      required={required}
      className={fieldClassName}
    >
      {prefix || suffix ? (
        <div className="relative">
          {prefix ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-ink-muted"
            >
              {prefix}
            </span>
          ) : null}
          {input}
          {suffix ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-ink-muted"
            >
              {suffix}
            </span>
          ) : null}
        </div>
      ) : (
        input
      )}
    </Field>
  );
}
