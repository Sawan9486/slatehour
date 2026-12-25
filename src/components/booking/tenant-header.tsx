import Link from "next/link";
import { cn } from "@/lib/cn";
import type { Address as AddressValue } from "@/lib/db/schema";
import { addressLine } from "@/lib/public/address";
import { TenantMark } from "./tenant-mark";
import { keepTail } from "@/components/ui/keep";

export { addressLine };

/**
 * The tenant's wordmark: its drawn mark in the accent, the name in the display face, the address
 * under it. "home" is the booking home's own header (a heading); "flow" is the small one on every
 * later step, linking back home.
 */
export function TenantHeader({
  slug,
  name,
  address,
  logoUrl,
  variant,
  size = "large",
}: {
  slug: string;
  name: string;
  address: AddressValue;
  /** An uploaded logo, in place of the drawn mark. */
  logoUrl?: string | null;
  variant: "home" | "flow";
  /** "compact" for a narrow column (Stonecrop's split layout). */
  size?: "large" | "compact";
}) {
  if (variant === "flow") {
    return (
      <header className="border-b border-rule">
        <div className="mx-auto flex max-w-home items-center gap-3 px-4 py-4 md:px-6">
          <Link
            href={`/b/${slug}`}
            className="flex min-h-12 items-center gap-3 text-ink hover:text-accent-deep md:min-h-10"
          >
            <TenantMark slug={slug} logoUrl={logoUrl} className="size-8 text-accent" />
            <span className="font-display text-lg">{name}</span>
          </Link>
        </div>
      </header>
    );
  }
  return (
    <div className="flex items-start gap-4">
      <TenantMark
        slug={slug}
        logoUrl={logoUrl}
        className="mt-1 size-10 shrink-0 text-accent md:size-12"
      />
      <div className="flex min-w-0 flex-col gap-1">
        <h1
          className={cn(
            "font-display text-xl min-[390px]:text-2xl",
            // On a tablet the compact column is 230 px for the name: one step smaller.
            size === "large" ? "md:text-3xl" : "md:max-lg:text-xl",
          )}
        >
          {keepTail(name)}
        </h1>
        <p className="text-ink-muted">{addressLine(address)}</p>
      </div>
    </div>
  );
}
