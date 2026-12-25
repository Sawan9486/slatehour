"use client";

import { Switch as RadixSwitch } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { rowLabel } from "./choice";

type SwitchProps = {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  checked?: boolean;
  defaultChecked?: boolean;
  disabled?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  preview?: "focus";
};

/** On/off setting that applies at once. Square-shouldered track, 2px radius: no pill. */
export function Switch({ id, label, hint, preview, ...props }: SwitchProps) {
  return (
    // The label's ::after covers the row, so the whole row toggles the switch.
    <div data-tap-row="" className="relative flex min-h-12 items-center justify-between gap-4 py-2">
      <span className="flex flex-col">
        <label htmlFor={id} className={rowLabel(props.disabled)}>
          {label}
        </label>
        {hint ? (
          <span id={`${id}-hint`} className="text-sm text-ink-muted">
            {hint}
          </span>
        ) : null}
      </span>
      <RadixSwitch.Root
        id={id}
        aria-describedby={hint ? `${id}-hint` : undefined}
        data-preview={preview}
        className={cn(
          "group relative inline-flex h-6 w-10 shrink-0 items-center rounded-sm border border-border-input bg-paper-sunk p-0",
          "hover:border-ink data-[state=checked]:border-accent data-[state=checked]:bg-accent",
          "data-[preview=focus]:focus-ring",
          "disabled:cursor-not-allowed disabled:border-rule disabled:bg-paper data-[state=checked]:disabled:bg-ink-faint data-[state=checked]:disabled:border-ink-faint",
        )}
        {...props}
      >
        <RadixSwitch.Thumb className="block size-4 translate-x-1 rounded-sm bg-ink-muted group-disabled:bg-rule data-[state=checked]:translate-x-5 data-[state=checked]:bg-on-dark" />
      </RadixSwitch.Root>
    </div>
  );
}
