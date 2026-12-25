// The bookings table's filters in one row (DESIGN.md section 7): a plain GET form, so every
// filtered view has an address and works without JavaScript. Applying starts again at page 1.

import { buttonClasses } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { BookingFilter } from "@/lib/dashboard/bookings";

export function BookingsFilters({
  action,
  filter,
  statuses,
  people,
  clearable,
}: {
  action: string;
  filter: Pick<BookingFilter, "from" | "to" | "status" | "staffId" | "q">;
  statuses: { value: string; label: string }[];
  /** The staff to choose from (owner); null hides the choice (staff see their own). */
  people: { id: string; name: string }[] | null;
  /** Whether anything differs from the default view, which shows Clear. */
  clearable: boolean;
}) {
  return (
    <form
      method="get"
      action={action}
      role="search"
      aria-label="Filter bookings"
      className="grid grid-cols-2 items-end gap-3 border-b border-rule px-4 py-4 md:flex md:flex-wrap md:px-8"
    >
      <Input
        id="f-from"
        name="from"
        type="date"
        label="From"
        defaultValue={filter.from ?? ""}
        fieldClassName="md:w-[160px]"
      />
      <Input
        id="f-to"
        name="to"
        type="date"
        label="To"
        defaultValue={filter.to ?? ""}
        fieldClassName="md:w-[160px]"
      />
      <Select
        id="f-status"
        name="status"
        label="Status"
        defaultValue={filter.status ?? ""}
        options={[{ value: "", label: "Any status" }, ...statuses]}
      />
      {people ? (
        <Select
          id="f-staff"
          name="staff"
          label="Staff"
          defaultValue={filter.staffId ?? ""}
          options={[
            { value: "", label: "Everyone" },
            ...people.map((p) => ({ value: p.id, label: p.name })),
          ]}
        />
      ) : null}
      <Input
        id="f-q"
        name="q"
        type="search"
        label="Client"
        placeholder="Name or email"
        defaultValue={filter.q ?? ""}
        fieldClassName="col-span-2 md:w-[256px]"
      />
      <div className="col-span-2 flex items-center gap-2">
        <button type="submit" className={buttonClasses("secondary", "sm")}>
          Apply
        </button>
        {clearable ? (
          <a href={action} className={buttonClasses("quiet", "sm")}>
            Clear
          </a>
        ) : null}
      </div>
    </form>
  );
}
