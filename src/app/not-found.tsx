import { DemoBanner } from "@/components/ui/demo-banner";
import Link from "next/link";
import { NotFoundBlock } from "@/components/ui/empty-state";

const linkClass =
  "inline-flex min-h-12 items-center text-primary underline underline-offset-4 hover:text-primary-deep md:min-h-10";

// The styled 404 (DESIGN.md section 8). Keep it static: this file is part of every route, so a
// request-time call here would stop the home page from being built ahead. Also used for unknown tenant slugs under /b/.
export default function NotFound() {
  return (
    <>
      <DemoBanner />
      <main className="mx-auto max-w-flow px-4 py-24">
        <h1 className="sr-only">Page not found</h1>
        <NotFoundBlock
          links={
            <>
              <Link href="/" className={linkClass}>
                Slatehour home
              </Link>
              <Link href="/b/juniper-row" className={linkClass}>
                Juniper Row Salon
              </Link>
              <Link href="/b/stonecrop" className={linkClass}>
                Stonecrop Physical Therapy
              </Link>
            </>
          }
        />
      </main>
    </>
  );
}
