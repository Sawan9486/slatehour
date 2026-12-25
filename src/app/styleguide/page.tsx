import type { Metadata } from "next";
import Link from "next/link";
import { SlatehourMark } from "@/components/brand/marks";
import { Banner } from "@/components/ui/banner";
import { SECTIONS } from "./section";
import { PaletteSection, SpaceSection, TypographySection } from "./sections-foundation";
import { ButtonsSection, FormsSection } from "./sections-controls";
import { BookingSection } from "./sections-booking";
import { DashboardSection } from "./sections-dashboard";
import { FeedbackSection, FocusSection, IconsSection } from "./sections-feedback";
import { OutboxSection } from "./sections-outbox";
import { SignInSection } from "./sections-signin";

export const metadata: Metadata = {
  title: "Styleguide",
  description: "Slatehour design tokens and components.",
  robots: { index: false, follow: false },
};

export default function StyleguidePage() {
  return (
    <>
      <aside aria-label="Demo notice">
        <Banner kind="demo">
          Demo with fictional businesses. No real payments. Emails go to the demo outbox, not to
          inboxes.
        </Banner>
      </aside>
      <div className="mx-auto grid max-w-page gap-x-12 px-4 sm:px-6 lg:grid-cols-[200px_minmax(0,1fr)] lg:px-8">
        <header className="flex flex-col gap-4 pt-10 pb-6 lg:sticky lg:top-0 lg:max-h-dvh lg:self-start lg:overflow-y-auto lg:pb-10">
          <Link
            href="/"
            className="flex min-h-12 items-center gap-2 self-start text-ink lg:min-h-10"
          >
            <SlatehourMark className="size-6 text-mark" />
            <span className="font-display text-lg">Slatehour</span>
          </Link>
          <div>
            <h1 className="text-2xl">Styleguide</h1>
            <p className="mt-2 text-sm text-ink-muted">
              Tokens and components, every state. Ruled, clear, unhurried.
            </p>
          </div>
          <nav aria-label="Styleguide sections">
            <ol className="flex flex-wrap gap-x-4 gap-y-1 text-sm lg:flex-col">
              {SECTIONS.map((s, i) => (
                <li key={s.id}>
                  <a
                    href={`#${s.id}`}
                    className="inline-flex min-h-12 items-center gap-2 lg:min-h-8 text-ink hover:text-primary hover:underline"
                  >
                    <span className="num w-4 text-right text-xs text-ink-muted">{i + 1}</span>
                    {s.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </header>
        <main className="min-w-0 pt-6 lg:pt-10">
          <PaletteSection />
          <TypographySection />
          <SpaceSection />
          <ButtonsSection />
          <FormsSection />
          <BookingSection />
          <DashboardSection />
          <FeedbackSection />
          <IconsSection />
          <FocusSection />
          <OutboxSection />
          <SignInSection />
        </main>
      </div>
    </>
  );
}
