import { getRoles, queryAllByRole } from "@testing-library/dom";

// Plain DOM checks for component tests, built on @testing-library/dom only (no jest-dom).
// Names and descriptions use the same calculation as getByRole({ name, description }).

type Text = string | RegExp;

function rolesOf(el: Element): string[] {
  return Object.entries(getRoles(document.body))
    .filter(([, elements]) => elements.includes(el as HTMLElement))
    .map(([role]) => role);
}

/** True when `el` has accessible name `name` (exact string, or matching RegExp). */
export function hasName(el: Element | null, name: Text): boolean {
  if (!el) return false;
  return rolesOf(el).some((role) =>
    queryAllByRole(document.body, role, { name, hidden: true }).includes(el as HTMLElement),
  );
}

/** True when `el` has accessible description `description`. */
export function hasDescription(el: Element | null, description: Text): boolean {
  if (!el) return false;
  return rolesOf(el).some((role) =>
    queryAllByRole(document.body, role, { description, hidden: true }).includes(el as HTMLElement),
  );
}

/** Native `disabled`, or `aria-disabled="true"`. */
export function isDisabled(el: Element): boolean {
  return (el as HTMLButtonElement).disabled === true || el.getAttribute("aria-disabled") === "true";
}

/** Native `checked` for inputs, otherwise `aria-checked="true"` (Radix switch, ARIA radios). */
export function isChecked(el: Element): boolean {
  return el instanceof HTMLInputElement ? el.checked : el.getAttribute("aria-checked") === "true";
}

/** Text content with whitespace collapsed, as a reader would see it. */
export function text(el: Element | null): string {
  return (el?.textContent ?? "").replace(/\s+/g, " ").trim();
}
