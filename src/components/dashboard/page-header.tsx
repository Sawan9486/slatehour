import type { ReactNode } from "react";
import { keepTail } from "@/components/ui/keep";

/** The top of a dashboard page: a Newsreader title, an optional plain line, and actions. */
export function PageHeader({
  title,
  children,
  actions,
}: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 border-b border-rule px-4 py-6 sm:flex-row sm:items-end sm:justify-between md:px-8">
      <div className="flex min-w-0 flex-col gap-2">
        <h1 className="font-display text-2xl">{keepTail(title)}</h1>
        {children}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}
