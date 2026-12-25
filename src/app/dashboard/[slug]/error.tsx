"use client";

import { ErrorState } from "@/components/ui/error-state";
import { useParams } from "next/navigation";

export default function DashboardError() {
  const { slug } = useParams<{ slug: string }>();
  return (
    <main id="main" className="mx-auto w-full max-w-page px-4 py-12 md:px-8">
      <ErrorState
        // A full reload: the first try may have failed before the page's own code arrived.
        onRetry={() => window.location.reload()}
        way={
          <a
            href={`/dashboard/${slug}`}
            className="inline-flex min-h-12 items-center text-accent underline underline-offset-4"
          >
            Back to today
          </a>
        }
      />
    </main>
  );
}
