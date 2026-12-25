import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Keep } from "./keep";

/**
 * A ruled, blank page drawn with CSS lines (the same treatment as the 404), a plain sentence
 * and one way forward.
 */
export function EmptyState({
  title,
  children,
  action,
  ruled = true,
  className,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  ruled?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-6", className)}>
      {ruled ? (
        <span
          aria-hidden="true"
          className="ruled-page block h-24 w-20 shrink-0 border border-rule"
        />
      ) : null}
      <div className="flex max-w-prose flex-col gap-2">
        <p className="font-display text-lg">{title}</p>
        {children ? <div className="text-sm text-ink-muted">{children}</div> : null}
        {action ? <div className="pt-2">{action}</div> : null}
      </div>
    </div>
  );
}

/** The 404 block: a ruled empty diary page with a sentence set large. */
export function NotFoundBlock({ links }: { links: ReactNode }) {
  return (
    <div className="grid gap-8 md:grid-cols-[1fr_auto] md:items-end">
      <div className="flex flex-col gap-4">
        <p className="font-display text-2xl">
          This page isn&apos;t <Keep>in the book.</Keep>
        </p>
        <p className="max-w-prose text-ink-muted">
          The link may be old, or the page was moved. Try one of these instead.
        </p>
        <div className="flex flex-wrap gap-x-6 gap-y-2">{links}</div>
      </div>
      <div
        aria-hidden="true"
        className="ruled-page relative hidden h-32 w-24 border border-rule md:block"
      >
        <span className="absolute inset-y-0 left-6 border-l border-border-input" />
      </div>
    </div>
  );
}
