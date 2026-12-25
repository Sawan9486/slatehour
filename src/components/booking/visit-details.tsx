import type { Address as AddressValue } from "@/lib/db/schema";
import { formatUsPhone } from "@/lib/phone";
import { Icon } from "@/components/ui/icon";
import { MapPin, Phone } from "@/components/ui/icons";
import { addressLine } from "./tenant-header";

/** Address with a "Get directions" link, the phone number, and the parking or access note. */
export function VisitDetails({
  address,
  phone,
  accessHeading,
  accessLine,
}: {
  address: AddressValue;
  phone: string | null;
  accessHeading: string;
  accessLine: string | null;
}) {
  const directions = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addressLine(address))}`;
  const link =
    "inline-flex min-h-12 items-center gap-2 text-accent underline underline-offset-4 hover:text-accent-deep md:min-h-10";
  return (
    <div className="flex flex-col gap-4 text-sm">
      <div className="flex flex-col gap-1">
        <h2 className="font-display text-lg">Where to find us</h2>
        <address className="not-italic">
          {address.line1}
          {address.line2 ? <>, {address.line2}</> : null}
          <br />
          {address.city}, {address.region} {address.postal}
        </address>
        <a href={directions} className={link} rel="noopener noreferrer" target="_blank">
          <Icon icon={MapPin} />
          Get directions<span className="sr-only"> (opens a map in a new tab)</span>
        </a>
        {phone ? (
          <a href={`tel:${phone}`} className={`num ${link}`}>
            <Icon icon={Phone} />
            {formatUsPhone(phone)}
          </a>
        ) : null}
      </div>
      {accessLine ? (
        <div className="flex flex-col gap-1 border-t border-rule pt-4">
          <h2 className="font-display text-lg">{accessHeading}</h2>
          <p>{accessLine}</p>
        </div>
      ) : null}
    </div>
  );
}
