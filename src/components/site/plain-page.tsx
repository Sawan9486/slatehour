import type { ReactNode } from "react";
import { SiteFrame } from "./site-frame";

/** A page of plain text: a title and ruled sections. */
export function PlainPage({
  title,
  intro,
  sections,
}: {
  title: string;
  intro: ReactNode;
  sections: { heading: string; body: ReactNode }[];
}) {
  return (
    <SiteFrame>
      <main className="mx-auto max-w-page px-4 pt-8 md:px-8 md:pt-12">
        <h1 className="font-display text-2xl md:text-3xl">{title}</h1>
        <p className="mt-4 max-w-prose text-md">{intro}</p>
        <div className="mt-10 flex flex-col">
          {sections.map((s) => (
            <section
              key={s.heading}
              className="grid gap-x-6 gap-y-2 border-t border-rule py-6 md:grid-cols-12"
            >
              <h2 className="font-display text-lg md:col-span-4">{s.heading}</h2>
              <div className="flex max-w-prose flex-col gap-3 md:col-span-8">{s.body}</div>
            </section>
          ))}
        </div>
      </main>
    </SiteFrame>
  );
}
