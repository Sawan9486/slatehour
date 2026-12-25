import { cn } from "@/lib/cn";
import { JuniperSprig, SlatehourMark, StackedStone } from "@/components/brand/marks";

/**
 * The small mark beside a tenant's wordmark (DESIGN.md section 8): the logo it uploaded, else the
 * drawn one. Decorative: the name is always beside it.
 */
export function TenantMark({
  slug,
  logoUrl,
  className,
  size,
}: {
  slug: string;
  logoUrl?: string | null;
  className?: string;
  /** Pixels, where there are no classes: the favicon and the share card. */
  size?: number;
}) {
  if (logoUrl) {
    // A plain img: at most 200 KB, already the right file, and an SVG must stay an image.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logoUrl} alt="" className={cn("object-contain", className)} />;
  }
  const props = { className, width: size, height: size };
  if (slug === "juniper-row") return <JuniperSprig {...props} />;
  if (slug === "stonecrop") return <StackedStone {...props} />;
  return <SlatehourMark {...props} />;
}
