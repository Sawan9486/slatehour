import type { ReactNode } from "react";

// The heading rule: big text (24px and up) never ends with one word alone on its last line,
// and never breaks inside a phrase ("Cancel / this appointment?", not "Cancel this /
// appointment?"). Headings get text-wrap: balance in globals.css; these keep the phrases whole.
// A no-wrap span, not non-breaking spaces, so the text, its accessible name and search stay
// exactly the same.

/** Keeps a short phrase on one line. Use for the last two or three words of a heading. */
export function Keep({ children }: { children: ReactNode }) {
  return <span className="whitespace-nowrap">{children}</span>;
}

/**
 * For headings built from data (a business name, a date): keeps the last two words together, so
 * "Stonecrop Physical Therapy" breaks as "Stonecrop / Physical Therapy" and "Tuesday, December
 * 29" as "Tuesday, / December 29". Text of one or two words is returned as it is.
 */
export function keepTail(text: string): ReactNode {
  const words = text.trim().split(/\s+/);
  if (words.length < 3) return text;
  return (
    <>
      {words.slice(0, -2).join(" ")} <Keep>{words.slice(-2).join(" ")}</Keep>
    </>
  );
}
