"use client";

import { useEffect, useRef } from "react";
import { Icon } from "./icon";
import { TriangleAlert } from "./icons";

export type SummaryError = { id: string; message: string };

/**
 * Shown at the top of a form after a submit with problems (DESIGN.md section 11): takes focus,
 * says how many, and links each problem to its field. `attempt` changes with every submit, so a
 * second failed submit moves focus here again; attempt 0 is a still example and takes no focus.
 */
export function ErrorSummary({ errors, attempt }: { errors: SummaryError[]; attempt: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (attempt > 0 && errors.length > 0) ref.current?.focus();
  }, [attempt, errors.length]);
  if (errors.length === 0) return null;
  return (
    <div
      ref={ref}
      tabIndex={-1}
      aria-labelledby="error-summary-title"
      className="focus-ring flex flex-col gap-2 border-l-3 border-error bg-error-wash px-4 py-3"
    >
      <h2 id="error-summary-title" className="flex items-center gap-2 text-base font-medium">
        <Icon icon={TriangleAlert} className="text-error" />
        {errors.length === 1 ? "There's 1 problem" : `There are ${errors.length} problems`}
      </h2>
      <ul className="flex flex-col gap-1 text-sm">
        {errors.map((e) => (
          <li key={e.id}>
            <a
              href={`#${e.id}`}
              className="text-ink underline underline-offset-4"
              onClick={(ev) => {
                const target = document.getElementById(e.id);
                if (!target) return;
                ev.preventDefault();
                target.focus();
              }}
            >
              {e.message}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
