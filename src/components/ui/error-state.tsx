"use client";

import type { ReactNode } from "react";
import { Button } from "./button";
import { Icon } from "./icon";
import { TriangleAlert } from "./icons";

/**
 * When a page can't be shown: what happened in plain words, a way to try again and a way out.
 * Never the error itself: that is in the server's log.
 */
export function ErrorState({
  title = "This page didn't load.",
  children,
  onRetry,
  way,
  headingLevel: Heading = "h1",
}: {
  title?: string;
  children?: ReactNode;
  onRetry: () => void;
  /** A link elsewhere. */
  way: ReactNode;
  headingLevel?: "h1" | "h4";
}) {
  return (
    <div role="alert" className="flex max-w-prose flex-col items-start gap-4">
      <Heading className="flex items-start gap-3 font-display text-2xl">
        <span className="flex h-10 shrink-0 items-center text-error">
          <Icon icon={TriangleAlert} size={20} />
        </span>
        {title}
      </Heading>
      <p>
        {children ??
          "Something went wrong on our side. Nothing you did is lost: try again in a moment."}
      </p>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <Button onClick={onRetry}>Try again</Button>
        {way}
      </div>
    </div>
  );
}
