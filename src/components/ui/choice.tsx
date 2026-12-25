import type { InputHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "./icon";
import { Check } from "./icons";

type ChoiceProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "id"> & {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  preview?: "focus";
};

// Native inputs with appearance reset: keyboard, forms and screen readers keep working.
// The box is 16px (so the radio's 8px radius makes a true circle). The whole row is the click
// target and at least 48px tall: the label's ::after covers it (see rowLabel).
const box =
  "peer relative size-4 shrink-0 appearance-none border border-border-input bg-paper-raised " +
  "enabled:group-hover/row:border-ink checked:border-accent checked:bg-accent " +
  "data-[preview=focus]:focus-ring " +
  "disabled:cursor-not-allowed disabled:border-rule disabled:bg-paper-sunk disabled:checked:border-ink-faint";

/** Label text whose ::after covers the nearest `relative` row: the whole row is clickable. */
export function rowLabel(disabled?: boolean) {
  return cn(
    "text-base after:absolute after:inset-0 after:content-['']",
    disabled ? "text-ink-faint after:cursor-not-allowed" : "text-ink after:cursor-pointer",
  );
}

function Row({
  id,
  label,
  hint,
  disabled,
  children,
}: {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <div data-tap-row="" className="group/row relative flex min-h-12 items-start gap-3 py-3">
      <span className="relative flex h-6 w-5 shrink-0 items-center justify-center">{children}</span>
      <span className="flex flex-col">
        <label htmlFor={id} className={rowLabel(disabled)}>
          {label}
        </label>
        {hint ? (
          <span id={`${id}-hint`} className="text-sm text-ink-muted">
            {hint}
          </span>
        ) : null}
      </span>
    </div>
  );
}

export function Checkbox({ id, label, hint, preview, className, ...props }: ChoiceProps) {
  return (
    <Row id={id} label={label} hint={hint} disabled={props.disabled}>
      <input
        type="checkbox"
        id={id}
        aria-describedby={hint ? `${id}-hint` : undefined}
        data-preview={preview}
        className={cn(box, "rounded-sm disabled:checked:bg-ink-faint", className)}
        {...props}
      />
      <span className="pointer-events-none absolute inset-0 hidden items-center justify-center text-on-dark peer-checked:flex">
        <Icon icon={Check} />
      </span>
    </Row>
  );
}

export function Radio({ id, label, hint, preview, className, ...props }: ChoiceProps) {
  return (
    <Row id={id} label={label} hint={hint} disabled={props.disabled}>
      <input
        type="radio"
        id={id}
        aria-describedby={hint ? `${id}-hint` : undefined}
        data-preview={preview}
        // 8px radius on a 16px box: a true circle within the 8px radius limit.
        className={cn(box, "rounded-lg checked:bg-paper-raised", className)}
        {...props}
      />
      <span className="pointer-events-none absolute inset-0 hidden items-center justify-center text-accent peer-checked:flex peer-disabled:text-ink-faint">
        <span className="size-2 rounded-md bg-current" />
      </span>
    </Row>
  );
}

export function Fieldset({
  legend,
  children,
  className,
}: {
  legend: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <fieldset className={cn("flex flex-col", className)}>
      <legend className="mb-1 text-sm font-medium text-ink">{legend}</legend>
      {children}
    </fieldset>
  );
}
