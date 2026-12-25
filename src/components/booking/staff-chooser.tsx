"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/ui/icon";
import { Users } from "@/components/ui/icons";
import { useRovingRadio } from "./use-roving-radio";

export type StaffOption = {
  id: string;
  name: string;
  initial: string;
  credentials?: string;
  note?: string;
  disabled?: boolean;
};

export const ANYONE = "any";

/** "Anyone available" plus monogram tiles (no photos). A radiogroup with arrow keys. */
export function StaffChooser({
  staff,
  defaultValue = ANYONE,
  onChange,
  label = "Who would you like to see?",
}: {
  staff: StaffOption[];
  defaultValue?: string;
  onChange?: (id: string) => void;
  label?: string;
}) {
  const [value, setValue] = useState(defaultValue);
  const items = [
    { value: ANYONE, disabled: false },
    ...staff.map((s) => ({ value: s.id, disabled: s.disabled })),
  ];
  const { itemProps } = useRovingRadio(
    items,
    value,
    (v) => {
      setValue(v);
      onChange?.(v);
    },
    "staff",
  );
  const labelId = `staff-${staff.map((s) => s.id).join("-")}`;

  return (
    <div className="flex flex-col gap-3">
      <p id={labelId} className="text-sm font-medium">
        {label}
      </p>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        className="grid grid-cols-2 gap-2 sm:grid-cols-4"
      >
        <Tile {...itemProps(items[0]!)} checked={value === ANYONE}>
          <span className="flex size-10 items-center justify-center rounded-sm border border-current">
            <Icon icon={Users} size={20} />
          </span>
          <span className="text-sm font-medium">Anyone available</span>
        </Tile>
        {staff.map((s, i) => (
          <Tile
            key={s.id}
            {...itemProps(items[i + 1]!)}
            checked={value === s.id}
            disabled={s.disabled}
          >
            <span
              aria-hidden="true"
              className="flex size-10 items-center justify-center rounded-sm border border-current font-display text-lg"
            >
              {s.initial}
            </span>
            <span className="text-sm font-medium">
              {s.name}
              {s.credentials ? <span className="font-normal">, {s.credentials}</span> : null}
            </span>
            <span className="text-xs">
              {s.disabled ? "No open times in the next two weeks" : s.note}
            </span>
          </Tile>
        ))}
      </div>
    </div>
  );
}

type TileProps = ReturnType<ReturnType<typeof useRovingRadio>["itemProps"]> & {
  checked: boolean;
  disabled?: boolean;
  children: React.ReactNode;
};

function Tile({ checked, disabled, children, ...props }: TileProps) {
  return (
    <div
      {...props}
      className={cn(
        "flex min-h-24 cursor-pointer flex-col items-start gap-1 rounded-sm border p-3 text-left select-none",
        checked
          ? "border-accent bg-accent text-on-dark"
          : "border-rule bg-paper-raised text-ink hover:border-border-input [&_.text-xs]:text-ink-muted",
        disabled &&
          "cursor-not-allowed border-rule bg-paper text-ink-faint hover:border-rule [&_.text-xs]:text-ink-faint",
      )}
    >
      {children}
    </div>
  );
}
