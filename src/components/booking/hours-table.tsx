import { groupOpeningDays, type OpeningDay } from "@/lib/public/hours";

/** Opening hours as a small ruled table, runs of equal days grouped ("Tuesday – Friday"). */
export function HoursTable({ days, caption = "Hours" }: { days: OpeningDay[]; caption?: string }) {
  const rows = groupOpeningDays(days);
  return (
    <table className="w-full text-sm">
      <caption className="pb-2 text-left font-display text-lg">{caption}</caption>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} className="border-t border-rule">
            <th scope="row" className="py-2 pr-4 text-left align-top font-normal">
              {r.label}
            </th>
            <td className={r.hours === "Closed" ? "py-2 text-ink-muted" : "num py-2"}>{r.hours}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
