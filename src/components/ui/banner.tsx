import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "./icon";
import { Info, TriangleAlert } from "./icons";

export type BannerKind = "demo" | "past-due" | "paused";

const kinds: Record<BannerKind, { className: string; icon: typeof Info; label: string }> = {
  demo: { className: "bg-info-wash text-info", icon: Info, label: "Demo" },
  "past-due": {
    // Ruled, so it stands apart from the amber demo strip right above it.
    className: "border-y border-warning bg-warning-wash text-warning",
    icon: TriangleAlert,
    label: "Payment problem",
  },
  paused: { className: "bg-error-wash text-error", icon: TriangleAlert, label: "Booking paused" },
};

/** A full-width strip at the top of a page. Thin for the demo notice, a little taller for problems. */
export function Banner({
  kind,
  children,
  action,
}: {
  kind: BannerKind;
  children: ReactNode;
  action?: ReactNode;
}) {
  const k = kinds[kind];
  return (
    <div
      role={kind === "demo" ? "note" : "alert"}
      aria-label={k.label}
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-1 px-4 text-sm",
        kind === "demo" ? "py-2" : "py-3",
        k.className,
      )}
    >
      <span className="flex items-start gap-2">
        <span className="flex h-5 items-center">
          <Icon icon={k.icon} />
        </span>
        <span className="text-ink">{children}</span>
      </span>
      {action ? <span className="ml-auto">{action}</span> : null}
    </div>
  );
}
