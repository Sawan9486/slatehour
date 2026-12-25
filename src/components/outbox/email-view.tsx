import { summarizeIcs } from "@/lib/ics/parse";
import type { OutboxEmailData } from "@/lib/outbox/queries";
import { eventTime, sentAt } from "@/lib/outbox/format";
import { AttachmentCard, IcsSummary } from "./attachment";
import { EmailFrame } from "./email-frame";
import { DeliveryStrip, EmailHeader } from "./email-header";

/**
 * One stored email as it would arrive (PRD F31.3, F31.4): the letter-style header, the plain
 * delivery line, the sheet on the desk, then the calendar attachment and what's inside it.
 */
export function EmailView({
  email,
  zone,
  icsHref,
}: {
  email: OutboxEmailData;
  zone: string;
  icsHref: string;
}) {
  const ics = email.ics ? summarizeIcs(email.ics) : null;
  return (
    <article aria-label={`Email: ${email.subject}`} className="flex min-w-0 flex-col gap-6">
      <EmailHeader
        from={email.fromName}
        to={`${email.toName} <${email.toEmail}>`}
        date={sentAt(email.createdAt, zone)}
        subject={email.subject}
        attachment={email.ics ? "appointment.ics" : undefined}
      />
      <DeliveryStrip
        delivery={email.delivery === "owner_copy" ? "owner_copy" : "outbox"}
        wouldGoTo={email.toEmail}
      />
      <EmailFrame title={`Email: ${email.subject}`} html={email.html} text={email.textBody} />
      {email.ics && ics ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <AttachmentCard
              name="appointment.ics"
              sizeBytes={new TextEncoder().encode(email.ics).length}
              href={icsHref}
            />
          </div>
          <IcsSummary
            method={ics.method === "CANCEL" ? "CANCEL" : "REQUEST"}
            uid={ics.uid ?? ""}
            sequence={ics.sequence ?? 0}
            previousSequence={email.previousSequence ?? undefined}
            starts={ics.start ? eventTime(ics.start, zone) : ""}
            ends={ics.end ? eventTime(ics.end, zone) : ""}
            location={ics.location ?? ""}
          />
        </div>
      ) : null}
    </article>
  );
}
