import Image from "next/image";
import { cn } from "@/lib/cn";
import { SEEDED_COVERS } from "@/lib/tenancy/covers";
import { TenantMark } from "./tenant-mark";

/**
 * Full-bleed cover, 28vh on mobile and 40vh from tablet up, with nothing set over it (DESIGN.md
 * section 7). Without a photo, a plain band in the tenant wash with the drawn mark set large and
 * quarter-hour rules, lower, so the services come sooner.
 */
export function Cover({
  slug,
  src,
  alt,
  ownLogo = false,
}: {
  slug: string;
  src: string | null;
  alt: string;
  /** The business has its own logo, so the drawn mark isn't shown large beside it. */
  ownLogo?: boolean;
}) {
  const seeded = src ? SEEDED_COVERS[src] : undefined;
  if (src) {
    return (
      <div
        data-cover="photo"
        className="relative h-[28vh] w-full overflow-hidden bg-paper-sunk md:h-[40vh]"
      >
        <Image
          src={src}
          alt={seeded?.alt ?? alt}
          fill
          priority
          // On a phone the picture is drawn 1.4 screens wide; asking for one screen halves the
          // download (42 KB) and still gives nearly two pixels for each.
          sizes="100vw"
          className={cn("object-cover", seeded?.focus)}
          // An upload is 400 KB at most and may be gone tomorrow: not worth a resized copy.
          unoptimized={src.includes("/media/")}
        />
      </div>
    );
  }
  return (
    <div
      aria-hidden="true"
      data-cover="placeholder"
      className="cover-rules relative flex h-[18vh] w-full items-center justify-end overflow-hidden bg-accent-wash md:h-[24vh]"
    >
      {ownLogo ? null : (
        <TenantMark slug={slug} className="mr-[8%] h-[64%] w-auto text-accent opacity-60" />
      )}
    </div>
  );
}
