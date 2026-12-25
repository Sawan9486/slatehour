import { siteCard } from "@/lib/tenancy/brand-image";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Slatehour: an appointment book for small businesses";

export default function Image() {
  return siteCard();
}
