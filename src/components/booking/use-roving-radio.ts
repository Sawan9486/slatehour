"use client";

import { useRef, type KeyboardEvent, type MouseEvent } from "react";
import { useEarly } from "@/components/early/use-early";

/**
 * Keyboard model for a radiogroup (WAI-ARIA APG): one tab stop on the checked item (or the
 * first enabled one); arrows move and select, skipping disabled items and wrapping; Home and End
 * jump to the ends.
 */
export function useRovingRadio<T extends { value: string; disabled?: boolean }>(
  items: T[],
  value: string | undefined,
  onChange: (value: string) => void,
  /** Keeps a tap made before the page works (components/early): the last one per name. */
  early: string,
) {
  const kept = useEarly(early);
  const refs = useRef(new Map<string, HTMLElement>());
  const enabled = items.filter((i) => !i.disabled);
  const tabStop = enabled.some((i) => i.value === value) ? value : enabled[0]?.value;

  function move(from: string, key: string) {
    const index = enabled.findIndex((i) => i.value === from);
    let next: number | undefined;
    if (key === "ArrowRight" || key === "ArrowDown") next = (index + 1) % enabled.length;
    else if (key === "ArrowLeft" || key === "ArrowUp")
      next = (index - 1 + enabled.length) % enabled.length;
    else if (key === "Home") next = 0;
    else if (key === "End") next = enabled.length - 1;
    if (next === undefined) return false;
    const target = enabled[next];
    if (!target) return false;
    onChange(target.value);
    refs.current.get(target.value)?.focus();
    return true;
  }

  function itemProps(item: T) {
    const checked = item.value === value;
    return {
      ref: (el: HTMLElement | null) => {
        if (el) refs.current.set(item.value, el);
        else refs.current.delete(item.value);
      },
      role: "radio" as const,
      "aria-checked": checked,
      "aria-disabled": item.disabled || undefined,
      tabIndex: item.value === tabStop ? 0 : -1,
      ...kept,
      onClick: (e: MouseEvent) => {
        e.preventDefault(); // answered: the early-tap script leaves it alone
        if (!item.disabled) onChange(item.value);
      },
      onKeyDown: (e: KeyboardEvent) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          if (!item.disabled) onChange(item.value);
          return;
        }
        if (move(item.value, e.key)) e.preventDefault();
      },
    };
  }

  return { itemProps };
}
