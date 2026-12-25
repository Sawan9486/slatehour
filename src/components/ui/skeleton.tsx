import { cn } from "@/lib/cn";

/** A still grey shape. No shimmer: motion is kept for state changes only. */
export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("block rounded-sm bg-paper-sunk", className)} />;
}

/** Wraps skeleton content with one accessible "Loading" announcement. */
export function LoadingRegion({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div role="status" aria-label={label} className={className}>
      {children}
    </div>
  );
}
