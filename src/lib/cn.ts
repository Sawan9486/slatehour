/** Joins class names, skipping falsy values. A few lines instead of a library. */
export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}
