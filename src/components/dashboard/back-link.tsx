import type { ReactNode } from "react";
import { Icon } from "@/components/ui/icon";
import { ChevronLeft } from "@/components/ui/icons";

/** "‹ All bookings": the way back from a record to its list. */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <div className="px-4 pt-4 md:px-8">
      <a
        href={href}
        className="inline-flex min-h-12 items-center gap-1 text-sm text-accent underline-offset-4 hover:underline focus-visible:focus-ring md:min-h-10"
      >
        <Icon icon={ChevronLeft} />
        {children}
      </a>
    </div>
  );
}
