"use client";

import { useRouter } from "next/navigation";
import { Select } from "@/components/ui/select";

/** Picks a person (or everyone, when `allLabel` is given). Changing it loads their page. */
export function StaffPicker({
  value,
  staff,
  hrefFor,
  id = "week-staff",
  allLabel = "All staff",
}: {
  value: string;
  staff: { id: string; name: string }[];
  /** The URL for each choice ("all" is everyone), built on the server. */
  hrefFor: Record<string, string>;
  id?: string;
  /** Null leaves out the everyone choice. */
  allLabel?: string | null;
}) {
  const router = useRouter();
  return (
    <Select
      id={id}
      label={<span className="sr-only">Show</span>}
      value={value}
      onChange={(e) => {
        const href = hrefFor[e.currentTarget.value];
        if (href) router.push(href);
      }}
      options={[
        ...(allLabel ? [{ value: "all", label: allLabel }] : []),
        ...staff.map((s) => ({ value: s.id, label: s.name })),
      ]}
      className="min-w-32 text-sm md:min-h-10"
    />
  );
}
