"use client";

import { ErrorState } from "@/components/ui/error-state";
import "./globals.css";

/** Only when the root layout itself fails: it replaces the whole document. */
export default function GlobalError() {
  return (
    <html lang="en-US">
      <body className="min-h-dvh bg-paper text-ink antialiased">
        <title>Slatehour</title>
        <main className="mx-auto max-w-page px-4 py-16">
          <ErrorState
            onRetry={() => window.location.reload()}
            way={
              // eslint-disable-next-line @next/next/no-html-link-for-pages -- the router may be what failed
              <a href="/" className="inline-flex min-h-12 items-center underline">
                Slatehour home
              </a>
            }
          />
        </main>
      </body>
    </html>
  );
}
