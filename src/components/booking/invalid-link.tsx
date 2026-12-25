import { formatUsPhone } from "@/lib/phone";

/**
 * A manage link that doesn't work (PRD F8.7): wrong, expired, or another business's. One page
 * for all of them, so it gives no hint whether a booking exists.
 */
export function InvalidLink({
  slug,
  name,
  phone,
  outboxCopy = false,
}: {
  slug: string;
  name: string;
  phone: string | null;
  /** The stand-in link from a demo outbox copy of an email, not a client's real link. */
  outboxCopy?: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="font-display text-2xl">This link doesn&apos;t work</h1>
      {outboxCopy ? (
        <p>
          This is the manage link from the demo outbox&apos;s copy of an email. The outbox keeps a
          copy of every email, so its copies don&apos;t carry the client&apos;s private link. The
          real link is on the confirmation page you saw after booking.
        </p>
      ) : (
        <p>
          It may have run out, or part of it may be missing. Booking links stop working 30 days
          after the appointment.
        </p>
      )}
      {outboxCopy ? null : (
        <a
          href={`/b/${slug}/find`}
          className="inline-flex min-h-12 items-center self-start text-accent underline underline-offset-4 hover:text-accent-deep"
        >
          Find my booking
        </a>
      )}
      {phone ? (
        <p>
          Or call {name} on{" "}
          <a
            href={`tel:${phone}`}
            className="num text-accent underline underline-offset-4 hover:text-accent-deep"
          >
            {formatUsPhone(phone)}
          </a>
          .
        </p>
      ) : null}
      <a
        href={`/b/${slug}`}
        className="inline-flex min-h-12 items-center self-start text-accent underline underline-offset-4 hover:text-accent-deep"
      >
        Book an appointment
      </a>
    </div>
  );
}

/** The invalid link as a whole page body. */
export function InvalidLinkPage(props: Parameters<typeof InvalidLink>[0]) {
  return (
    <main className="mx-auto w-full max-w-flow px-4 py-12">
      <InvalidLink {...props} />
    </main>
  );
}
