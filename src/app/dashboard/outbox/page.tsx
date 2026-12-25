import { redirect } from "next/navigation";
import { connection } from "next/server";
import { dashboardMemberships } from "@/lib/dashboard/access";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// The outbox's old address: to the first business's outbox, keeping the filters.
export default async function OldOutbox({ searchParams }: Props) {
  await connection();
  const me = await dashboardMemberships();
  if (!me) redirect("/signin?next=/dashboard/outbox");
  const first = me.memberships[0];
  if (!first) redirect("/dashboard");
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams))
    if (typeof v === "string") query.set(k, v);
  const q = query.toString();
  redirect(`/dashboard/${first.tenantSlug}/outbox${q ? `?${q}` : ""}`);
}
