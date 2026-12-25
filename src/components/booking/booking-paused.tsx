import { Icon } from "@/components/ui/icon";
import { Phone } from "@/components/ui/icons";
import { Keep } from "@/components/ui/keep";
import { formatUsPhone } from "@/lib/phone";

/**
 * In place of booking when the business's plan has been unpaid for 7 days (PRD F16.10). Says what
 * to do, never why. Bookings already made can still be seen, moved and canceled.
 */
export function BookingPaused({
  phone,
  headingLevel = "h1",
}: {
  phone: string | null;
  headingLevel?: "h1" | "h2" | "h3";
}) {
  const H = headingLevel;
  const shown = phone ? formatUsPhone(phone) : null;
  return (
    <div role="status" className="flex flex-col gap-2 border-l-3 border-accent bg-accent-wash p-4">
      <H className="font-display text-xl">
        Online booking <Keep>is paused</Keep>
      </H>
      {shown ? (
        <p>
          Please call{" "}
          <a
            href={`tel:${phone}`}
            className="num inline-flex min-h-12 items-center gap-2 font-medium whitespace-nowrap underline underline-offset-4 md:min-h-0"
          >
            <Icon icon={Phone} />
            {shown}
          </a>
          .
        </p>
      ) : (
        <p>Please contact us to book.</p>
      )}
    </div>
  );
}
