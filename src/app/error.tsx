"use client";

import Link from "next/link";
import { ErrorState } from "@/components/ui/error-state";

export default function AppError() {
  return (
    <main id="main" className="mx-auto w-full max-w-page px-4 py-12 md:px-8">
      <ErrorState
        // A full reload: the first try may have failed before the page's own code arrived.
        onRetry={() => window.location.reload()}
        way={
          <Link
            href={"/"}
            className="inline-flex min-h-12 items-center text-accent underline underline-offset-4"
          >
            Slatehour home
          </Link>
        }
      />
    </main>
  );
}
