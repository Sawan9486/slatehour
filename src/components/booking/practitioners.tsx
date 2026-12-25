import type { HomeStaff } from "@/lib/public/home";

/** Practitioners as monogram tiles with credentials. No photos of people (DESIGN.md section 8). */
export function Practitioners({
  staff,
  heading,
  id = "practitioners",
}: {
  staff: HomeStaff[];
  heading: string;
  id?: string;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <h2 id={id} className="font-display text-xl">
        {heading}
      </h2>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {staff.map((s) => (
          <li key={s.id} className="flex items-start gap-3 border border-rule bg-paper-raised p-4">
            <span
              aria-hidden="true"
              className="flex size-12 shrink-0 items-center justify-center rounded-sm border border-accent font-display text-xl text-accent"
            >
              {s.initials}
            </span>
            <span className="flex flex-col">
              <span className="font-medium">
                {s.name}
                {s.credentials ? <span className="font-normal">, {s.credentials}</span> : null}
              </span>
              {s.bio ? <span className="text-sm text-ink-muted">{s.bio}</span> : null}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
