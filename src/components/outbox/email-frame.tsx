"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * The email as it arrives: a 600px sheet on a --paper-sunk desk. HTML is shown in a sandboxed
 * iframe via srcdoc (no scripts, no same-origin), with a plain-text switch above it. The page can't
 * measure a sandboxed email, so the height fits our usual emails; a longer one scrolls.
 */
export function EmailFrame({
  html,
  text,
  title,
  loading,
}: {
  html: string;
  text: string;
  title: string;
  loading?: boolean;
}) {
  const [mode, setMode] = useState<"html" | "text">("html");
  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label="Show email as" className="flex justify-end">
        <div className="inline-flex rounded-sm border border-border-input">
          {(["html", "text"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={cn(
                "min-h-12 px-3 text-sm first:rounded-l-sm last:rounded-r-sm md:min-h-10",
                mode === m
                  ? "bg-ink text-paper-raised"
                  : "bg-paper-raised text-ink hover:bg-paper-sunk",
              )}
            >
              {m === "html" ? "HTML" : "Plain text"}
            </button>
          ))}
        </div>
      </div>
      <div className="bg-paper-sunk px-2 py-6 sm:px-6">
        <div className="mx-auto w-full max-w-email bg-paper-raised shadow-1">
          {loading ? (
            <div
              role="status"
              aria-label="Loading email"
              className="flex h-[860px] xl:h-[780px] flex-col gap-4 p-8"
            >
              <Skeleton className="h-8 w-32" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-32 w-full" />
            </div>
          ) : mode === "html" ? (
            <iframe
              title={title}
              sandbox=""
              srcDoc={html}
              className="block h-[860px] xl:h-[780px] w-full border-0"
            />
          ) : (
            // A scrolling region must be focusable to be read with the keyboard (axe
            // scrollable-region-focusable); it is named and shows the focus ring.
            <pre
              // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- see above
              tabIndex={0}
              role="region"
              aria-label={`${title}, plain text`}
              className="focus-ring h-[860px] xl:h-[780px] overflow-auto p-6 font-mono text-sm whitespace-pre-wrap"
            >
              {text}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
