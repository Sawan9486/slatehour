import { formatUsPhone } from "@/lib/phone";

/** PRD F16.10's line for clients. It never says why: that is between the business and Slatehour. */
export function pausedLine(phone: string | null): string {
  return phone
    ? `Online booking is paused. Please call ${formatUsPhone(phone)}.`
    : "Online booking is paused. Please contact us to book.";
}
