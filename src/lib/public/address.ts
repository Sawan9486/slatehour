import type { Address } from "@/lib/db/schema";

/** "2213 Pennant Street, Austin, TX 78702". */
export function addressLine(a: Address): string {
  return `${a.line1}${a.line2 ? `, ${a.line2}` : ""}, ${a.city}, ${a.region} ${a.postal}`;
}
