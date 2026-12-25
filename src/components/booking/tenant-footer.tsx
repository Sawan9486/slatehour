import Link from "next/link";
import { SlatehourMark } from "@/components/brand/marks";

/** The foot of every public tenant page: the business's own note, then Slatehour's small mark. */
export function TenantFooter({ slug, note }: { slug: string; note: string | null }) {
  return (
    <footer className="mt-24 border-t border-rule">
      <div className="mx-auto flex max-w-home flex-col gap-3 px-4 py-8 text-sm text-ink-muted md:px-6">
        {note ? <p>{note}</p> : null}
        <p>
          <a
            href={`/b/${slug}/find`}
            className="inline-flex min-h-12 items-center text-accent underline underline-offset-4 hover:text-accent-deep md:min-h-10"
          >
            Find my booking
          </a>
        </p>
        <p className="flex flex-wrap items-center gap-2">
          <SlatehourMark className="size-5 text-mark" />
          <span>
            Booking by{" "}
            <Link
              href="/"
              className="text-primary underline underline-offset-4 hover:text-primary-deep"
            >
              Slatehour
            </Link>
            . A demo with fictional businesses.
          </span>
        </p>
      </div>
    </footer>
  );
}
