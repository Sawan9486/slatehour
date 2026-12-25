import { DemoBanner } from "@/components/ui/demo-banner";
import type { Metadata } from "next";
import { connection } from "next/server";
import { DemoSignIn, MagicLinkForm } from "@/components/auth/sign-in-forms";
import { EarlyTaps } from "@/components/early/early-taps";
import { SlatehourMark } from "@/components/brand/marks";
import { DEMO_ACCOUNT_KEYS, DEMO_ACCOUNTS } from "@/lib/auth/demo-accounts";
import { nextForBusiness, safeNextPath } from "@/lib/auth/redirect";
import { demoEnabled, magicLinkEnabled } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

const DEMO_BUSINESSES = DEMO_ACCOUNT_KEYS.map((key) => DEMO_ACCOUNTS[key].tenantSlug);

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// DESIGN.md section 7: narrow column, the email field only when magic links are set up, and in
// demo mode three ruled "Sign in as" rows.
export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const params = await searchParams;
  const next = safeNextPath(first(params.next));
  // Any error code Better Auth sends back after a magic link (expired, used, unknown address).
  const linkFailed = Boolean(first(params.error));
  const demo = demoEnabled();
  const magic = magicLinkEnabled();

  return (
    <>
      <EarlyTaps />
      <DemoBanner />
      <main className="mx-auto max-w-form px-4 py-16 md:py-24">
        <SlatehourMark className="size-8 text-mark" />
        <h1 className="mt-6 font-display text-2xl">Sign in to Slatehour</h1>
        {linkFailed ? (
          <p role="alert" className="mt-4 text-sm text-error">
            That sign-in link has expired or was already used. Ask for a new one.
          </p>
        ) : null}

        {demo ? (
          <section aria-labelledby="demo-heading" className="mt-10">
            <h2 id="demo-heading" className="text-lg">
              Try the demo
            </h2>
            <p className="mt-1 mb-4 text-sm text-ink-muted">
              Shared demo accounts. Everything resets every night.
            </p>
            <DemoSignIn
              accounts={DEMO_ACCOUNT_KEYS.map((key) => ({
                key,
                label: DEMO_ACCOUNTS[key].label,
                next: nextForBusiness(next, DEMO_ACCOUNTS[key].tenantSlug, DEMO_BUSINESSES),
              }))}
            />
          </section>
        ) : null}

        {magic ? (
          <section aria-labelledby="email-heading" className="mt-10">
            <h2 id="email-heading" className="text-lg">
              Sign in by email
            </h2>
            <p className="mt-1 mb-4 text-sm text-ink-muted">
              We&apos;ll send a one-time link to your address.
            </p>
            <MagicLinkForm next={next} />
          </section>
        ) : null}

        {!demo && !magic ? (
          <p className="mt-10 text-sm text-ink-muted">
            Sign-in isn&apos;t available here right now.
          </p>
        ) : null}
      </main>
    </>
  );
}
