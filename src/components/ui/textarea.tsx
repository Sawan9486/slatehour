"use client";

import { useState, type ReactNode, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/cn";
import { controlClasses, describedBy, Field, fieldIds } from "./field";
import type { PreviewState } from "./button";

export type TextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id"> & {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  /** With maxLength, shows a live "12 / 280" counter. */
  maxLength?: number;
  preview?: Exclude<PreviewState, "pressed">;
};

export function Textarea({
  id,
  label,
  hint,
  error,
  maxLength,
  required,
  preview,
  className,
  defaultValue,
  onChange,
  ...props
}: TextareaProps) {
  const [length, setLength] = useState(String(defaultValue ?? "").length);
  const ids = fieldIds(id, hint, error);
  const counterId = `${id}-count`;
  const counter =
    maxLength !== undefined ? (
      <span id={counterId} className="num text-xs text-ink-muted">
        {length} / {maxLength}
      </span>
    ) : null;
  return (
    <Field ids={ids} label={label} hint={hint} error={error} required={required} aside={counter}>
      <textarea
        id={id}
        required={required}
        maxLength={maxLength}
        defaultValue={defaultValue}
        aria-invalid={error ? true : undefined}
        aria-describedby={
          [describedBy(ids), counter ? counterId : null].filter(Boolean).join(" ") || undefined
        }
        data-preview={preview}
        onChange={(e) => {
          setLength(e.target.value.length);
          onChange?.(e);
        }}
        className={cn(controlClasses, "min-h-24 resize-y py-3 leading-6", className)}
        {...props}
      />
    </Field>
  );
}
