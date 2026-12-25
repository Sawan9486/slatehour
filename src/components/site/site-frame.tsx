import Link from "next/link";
import type { ReactNode } from "react";
import { SlatehourMark } from "@/components/brand/marks";
import { DemoBanner } from "@/components/ui/demo-banner";
import { env } from "@/env";

const quiet =
  "inline-flex min-h-12 items-center underline-offset-4 hover:underline focus-visible:focus-ring md:min-h-10";

/** Slatehour's own pages (home, demo terms, privacy): the wordmark, two links, and the foot. */
export function SiteFrame({ children }: { children: ReactNode }) {
  return (
    <>
      <DemoBanner />
      <header className="mx-auto flex max-w-page items-center justify-between gap-4 px-4 py-4 md:px-8">
        <Link href="/" className="inline-flex min-h-12 items-center gap-2 focus-visible:focus-ring">
          <SlatehourMark className="size-6 text-mark" />
          <span className="font-display text-lg">Slatehour</span>
        </Link>
        <nav aria-label="Slatehour" className="flex items-center gap-5 text-sm md:gap-8">
          <Link href="/#prices" className={quiet}>
            Prices
          </Link>
          <a href="/signin" className={quiet}>
            Sign in
          </a>
        </nav>
      </header>
      {children}
      <footer className="mt-20 border-t border-rule md:mt-32">
        <div className="mx-auto flex max-w-page flex-col gap-4 px-4 py-8 text-sm text-ink-muted md:flex-row md:items-center md:justify-between md:px-8">
          <p className="flex items-start gap-2">
            <SlatehourMark className="size-5 shrink-0 text-mark" />
            <span>A portfolio project. Both businesses are fictional and no payment is real.</span>
          </p>
          <ul className="flex flex-wrap gap-x-6">
            <li>
              <a href="/terms" className={quiet}>
                Demo terms
              </a>
            </li>
            <li>
              <a href="/privacy" className={quiet}>
                Privacy in this demo
              </a>
            </li>
            <li>
              <a href="/styleguide" className={quiet}>
                Styleguide
              </a>
            </li>
            {env.REPO_URL ? (
              <li>
                <a href={env.REPO_URL} className={quiet}>
                  Source on GitHub
                </a>
              </li>
            ) : null}
          </ul>
        </div>
      </footer>
    </>
  );
}
