import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { SignOutButton } from "@/components/auth/sign-in-forms";
import { dashboardMemberships } from "@/lib/dashboard/access";

export const metadata: Metadata = { title: "Dashboard", robots: { index: false } };

// /dashboard: to the first business the signed-in user belongs to. The business always comes
// from the user's own memberships (lib/dashboard/access.ts), never a cookie or header.
export default async function DashboardHome() {
  await connection();
  const me = await dashboardMemberships();
  if (!me) redirect("/signin?next=/dashboard");
  const first = me.memberships[0];
  if (first) redirect(`/dashboard/${first.tenantSlug}`);
  return (
    <main className="mx-auto max-w-form px-4 py-16">
      <h1 className="font-display text-2xl">No business yet</h1>
      <p className="mt-3 text-sm text-ink-muted">
        You&apos;re signed in, but this account isn&apos;t part of any business.
      </p>
      <div className="mt-8">
        <SignOutButton />
      </div>
    </main>
  );
}
