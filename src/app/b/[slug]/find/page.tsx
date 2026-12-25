import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { env } from "@/env";
import { FindForm } from "@/components/booking/find-form";
import { TenantHeader } from "@/components/booking/tenant-header";
import { getTenantBySlug } from "@/lib/tenancy/resolve-tenant";
import { findBookings } from "./actions";

export const metadata: Metadata = { title: "Find my booking", robots: { index: false } };

type Props = { params: Promise<{ slug: string }> };

// Find my booking (PRD F21): an email field and one answer for everyone.
export default async function FindPage({ params }: Props) {
  const tenant = await getTenantBySlug((await params).slug);
  if (!tenant) notFound();
  return (
    <>
      <TenantHeader
        slug={tenant.slug}
        name={tenant.name}
        address={tenant.address}
        logoUrl={tenant.logoUrl}
        variant="flow"
      />
      <main className="mx-auto flex w-full max-w-form flex-col gap-6 px-4 py-8 md:py-12">
        <h1 className="font-display text-2xl">Find my booking</h1>
        <FindForm action={findBookings.bind(null, tenant.slug)} demo={env.DEMO_MODE} />
      </main>
    </>
  );
}
