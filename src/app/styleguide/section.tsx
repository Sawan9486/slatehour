import type { ReactNode } from "react";

export const SECTIONS = [
  { id: "palette", title: "Palette" },
  { id: "typography", title: "Typography" },
  { id: "space", title: "Spacing, radius, shadow" },
  { id: "buttons", title: "Buttons" },
  { id: "forms", title: "Form controls" },
  { id: "booking", title: "Booking components" },
  { id: "dashboard", title: "Dashboard components" },
  { id: "feedback", title: "Feedback" },
  { id: "icons", title: "Icons" },
  { id: "focus", title: "Focus" },
  { id: "outbox", title: "Outbox" },
  { id: "signin", title: "Sign-in" },
] as const;

export type SectionId = (typeof SECTIONS)[number]["id"];

export function Section({
  id,
  note,
  children,
}: {
  id: SectionId;
  note: ReactNode;
  children: ReactNode;
}) {
  const index = SECTIONS.findIndex((s) => s.id === id);
  const title = SECTIONS[index]!.title;
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-8 border-t border-border-input pt-8 pb-16"
    >
      <div className="mb-8 flex flex-col gap-2">
        {/* The number sits in a pseudo-element: on one line with the title, outside its text. */}
        <h2
          id={`${id}-title`}
          data-index={index + 1}
          className="flex items-baseline gap-3 text-lg whitespace-nowrap min-[360px]:text-xl before:num before:font-sans before:text-sm before:font-medium before:text-ink-muted before:content-[attr(data-index)]"
        >
          {title}
        </h2>
        <div className="max-w-prose text-sm text-ink-muted">{note}</div>
      </div>
      {children}
    </section>
  );
}

export function Sub({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`min-w-0 ${className ?? ""}`}>
      <h3 className="mb-3 font-sans text-sm font-medium text-ink">{title}</h3>
      {children}
    </div>
  );
}
