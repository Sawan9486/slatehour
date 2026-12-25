import { LoadingRegion, Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/cn";
import { PageHeader } from "./page-header";

/**
 * A dashboard page while its data is read: the real title, then still grey shapes where the
 * content will be, so nothing jumps when it comes. The free database sleeps when nobody visits,
 * and the first page after that can take a few seconds.
 */
export function PageSkeleton({
  title,
  label,
  shape,
}: {
  title: string;
  /** "Loading bookings". */
  label: string;
  shape: SkeletonShape;
}) {
  return (
    <main id="main" className="flex min-w-0 flex-col">
      <PageHeader title={title}>
        <Skeleton className="h-5 w-[240px] max-w-full" />
      </PageHeader>
      <LoadingRegion label={label} className="flex flex-col gap-4 px-4 py-6 md:px-8">
        <PageShape shape={shape} />
      </LoadingRegion>
    </main>
  );
}

type SkeletonShape = "table" | "calendar" | "stats" | "ledger";

export function PageShape({ shape }: { shape: SkeletonShape }) {
  if (shape === "stats") return <Stats />;
  if (shape === "calendar") return <Calendar />;
  return <Rows ledger={shape === "ledger"} />;
}

function Rows({ ledger }: { ledger: boolean }) {
  return (
    <div className={cn("flex flex-col border-y border-rule", ledger && "md:max-w-ledger")}>
      {Array.from({ length: 9 }, (_, i) => (
        <div key={i} className="flex items-center gap-6 border-b border-rule py-3 last:border-b-0">
          <Skeleton className="h-5 w-24 shrink-0" />
          <span className="flex flex-1 flex-col gap-2">
            <Skeleton className={i % 3 === 0 ? "h-4 w-[60%]" : "h-4 w-[45%]"} />
            <Skeleton className="h-3 w-[30%]" />
          </span>
          <Skeleton className="h-6 w-20 shrink-0" />
        </div>
      ))}
    </div>
  );
}

function Stats() {
  return (
    <>
      <div className="grid grid-cols-2 gap-6 border-y border-rule py-5 md:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <span key={i} className="flex min-w-0 flex-col gap-3">
            <Skeleton className="h-4 w-20 max-w-full" />
            <Skeleton className="h-8 w-24 max-w-full" />
          </span>
        ))}
      </div>
      <Skeleton className="h-[200px] w-full" />
    </>
  );
}

function Calendar() {
  return (
    <>
      <div className="flex gap-3">
        <Skeleton className="h-10 w-32" />
        <Skeleton className="h-10 w-32" />
      </div>
      <div className="grid grid-cols-3 gap-2 md:grid-cols-5">
        {[128, 64, 96, 48, 112].map((height, i) => (
          <span key={i} className={cn("flex flex-col gap-3", i > 2 && "hidden md:flex")}>
            <Skeleton className="h-8" />
            <span style={{ height }} className="block bg-paper-sunk" />
            <Skeleton className="h-20" />
            <span style={{ height: 176 - height }} className="block bg-paper-sunk" />
          </span>
        ))}
      </div>
    </>
  );
}
