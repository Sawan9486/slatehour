"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * Why a form was refused, at its top. The button is often far below on a long form or a phone, so
 * the message takes the focus (and scrolls into view) each time `on`, the form's answer, changes.
 */
export function FormProblem({
  on,
  className,
  children,
}: {
  /** The answer being shown. Leave out for a still example: it takes no focus. */
  on?: unknown;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (on !== undefined) ref.current?.focus();
  }, [on]);
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="alert"
      className={cn(
        "border-l-3 border-error bg-error-wash px-4 py-3 text-sm focus:focus-ring",
        className,
      )}
    >
      {children}
    </div>
  );
}
