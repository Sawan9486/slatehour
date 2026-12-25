import { AttachmentCard, IcsSummary } from "@/components/outbox/attachment";
import { DeliveryStrip, EmailHeader } from "@/components/outbox/email-header";
import { EmailFrame } from "@/components/outbox/email-frame";
import { JobLine } from "@/components/outbox/job-line";
import { OutboxFilters } from "@/components/outbox/outbox-filters";
import { LedgerDay, OutboxRow } from "@/components/outbox/outbox-row";
import { Skeleton } from "@/components/ui/skeleton";
import { Section, Sub } from "./section";
import { confirmedEmail } from "@/lib/email/content";
import { SAMPLE_APPOINTMENTS, SAMPLE_BRANDS, SAMPLE_LINKS } from "@/lib/email/fixtures";
import { renderEmail } from "@/lib/email/render";

const ADDRESS = "2213 Pennant Street, Austin, TX 78702";

export async function OutboxSection() {
  // The real confirmation template (lib/email), with sample data.
  const brand = SAMPLE_BRANDS["juniper-row"];
  const sampleEmail = await renderEmail(
    confirmedEmail(
      brand,
      { firstName: "Hye-jin" },
      SAMPLE_APPOINTMENTS["juniper-row"],
      SAMPLE_LINKS("juniper-row"),
    ),
    brand,
  );
  return (
    <Section
      id="outbox"
      note="The carbon-copy book: every email the app would have sent, logged by time, recipient and subject. There's no domain on this demo, so nothing leaves the app, and every email says so."
    >
      <div className="grid gap-10 md:grid-cols-[300px_1fr] lg:grid-cols-[360px_1fr]">
        <div className="flex min-w-0 flex-col">
          <OutboxFilters kind="confirmed" q="park" hrefFor={() => "#outbox"} />
          <nav aria-label="Outbox, sample" className="mt-4">
            <LedgerDay>Tuesday, May 12</LedgerDay>
            {/* The 11:06 reminders run: Tomás's cut is about 24 hours away. */}
            <OutboxRow
              time="11:06"
              recipient="Tomás Reyes"
              subject="Reminder: Men's cut tomorrow at 11:00 AM"
              kind="reminder"
              href="#outbox"
              preview="hover"
            />
            <OutboxRow
              time="10:42"
              recipient="Hye-jin Park"
              subject={sampleEmail.subject}
              kind="confirmed"
              hasIcs
              href="#outbox"
              selected
            />
            <OutboxRow
              time="10:42"
              recipient="Dana"
              subject="New booking: Single-process color, Thu, May 14, 10:30 AM"
              kind="new_booking"
              href="#outbox"
            />
            <OutboxRow
              time="09:05"
              recipient="Marcus Bell"
              subject="Changed: your appointment is now Tue, May 12, 11:15 AM"
              kind="changed"
              hasIcs
              href="#outbox"
            />
            <OutboxRow
              time="08:30"
              recipient="Priyanka Rao"
              subject="Canceled: your appointment on Wed, May 13, 2:30 PM"
              kind="canceled"
              hasIcs
              href="#outbox"
            />
            <LedgerDay>Friday, May 8</LedgerDay>
            <OutboxRow
              time="14:03"
              recipient="Grace Holloway"
              subject="Your booking links at Juniper Row"
              kind="manage_links"
              href="#outbox"
              preview="focus"
            />
          </nav>
          <p className="mt-2 text-xs text-ink-muted">Selected, hover and focus rows; every kind.</p>
          <div className="mt-6 flex flex-col gap-1 border-t border-rule pt-3">
            <JobLine job="Reminders" state="recent" ranAgo="14 min ago" detail="1 sent" />
            <JobLine
              job="Reminders"
              state="recent"
              ranAgo="1 h ago"
              detail="failed; the next run tries again"
            />
            <JobLine job="Expire holds" state="late" ranAgo="3 h ago" helpHref="#outbox" />
            <JobLine job="Reset demo" state="never" />
          </div>
          <Sub title="Loading" className="mt-10">
            <div role="status" aria-label="Loading outbox" className="flex flex-col">
              {Array.from({ length: 3 }, (_, i) => (
                <div
                  key={i}
                  className="grid grid-cols-[56px_1fr_auto] gap-2 border-b border-rule bg-paper-raised py-3 pr-3 pl-3"
                >
                  <Skeleton className="h-3 w-8" />
                  <span className="flex flex-col gap-2">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-4 w-full" />
                  </span>
                  <Skeleton className="h-6 w-16" />
                </div>
              ))}
            </div>
          </Sub>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <EmailHeader
            from={sampleEmail.fromName}
            to="Hye-jin Park <hye-jin.park@example.com>"
            date="Tue, May 12, 2026, 10:42 AM CDT"
            subject={sampleEmail.subject}
            attachment="appointment.ics"
          />
          <DeliveryStrip delivery="outbox" wouldGoTo="hye-jin.park@example.com" />
          <DeliveryStrip delivery="owner_copy" wouldGoTo="hye-jin.park@example.com" />
          <EmailFrame
            title="Email: Your appointment at Juniper Row"
            html={sampleEmail.html}
            text={sampleEmail.text}
          />
          <div className="max-w-form">
            <AttachmentCard name="appointment.ics" sizeBytes={1214} href="#outbox" />
          </div>
          <div className="grid gap-8 lg:grid-cols-2">
            <Sub title="Changed email: REQUEST">
              <IcsSummary
                method="REQUEST"
                uid="6f1c2a9e-4b7d-4e2a-9c51-3d8e0b7f2a14@slatehour"
                sequence={1}
                previousSequence={0}
                starts="Tue, May 12, 11:15 AM CDT"
                ends="Tue, May 12, 11:45 AM CDT"
                location={ADDRESS}
              />
            </Sub>
            <Sub title="Canceled email: CANCEL">
              <IcsSummary
                method="CANCEL"
                uid="0b93d5e1-27c4-4f0a-8e6d-91a4c2f7b358@slatehour"
                sequence={1}
                previousSequence={0}
                starts="Wed, May 13, 2:30 PM CDT"
                ends="Wed, May 13, 5:30 PM CDT"
                location={ADDRESS}
              />
            </Sub>
          </div>
          <Sub title="Email loading">
            <EmailFrame title="Email loading" html="" text="" loading />
          </Sub>
        </div>
      </div>
    </Section>
  );
}
