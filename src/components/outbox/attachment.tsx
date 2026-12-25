import { buttonClasses } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Calendar, Download } from "@/components/ui/icons";

/** A ticket for the attached file, like the slot tickets: 2px radius, 1px rule border. */
export function AttachmentCard({
  name,
  sizeBytes,
  href,
}: {
  name: string;
  sizeBytes: number;
  href: string;
}) {
  const size = sizeBytes < 1024 ? `${sizeBytes} bytes` : `${(sizeBytes / 1024).toFixed(1)} KB`;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-sm border border-rule bg-paper-raised p-3">
      <span className="text-ink-muted">
        <Icon icon={Calendar} size={20} />
      </span>
      <span className="flex flex-col">
        <span className="text-sm font-medium">{name}</span>
        <span className="num text-xs text-ink-muted">{size}</span>
      </span>
      <a href={href} download={name} className={buttonClasses("secondary", "sm", "ml-auto")}>
        <Icon icon={Download} />
        Download
      </a>
    </div>
  );
}

export type IcsSummaryProps = {
  method: "REQUEST" | "CANCEL";
  uid: string;
  sequence: number;
  previousSequence?: number;
  starts: string;
  ends: string;
  location: string;
};

/** "What's inside" the ICS, so the update logic is visible: SEQUENCE shows what it was. */
export function IcsSummary({
  method,
  uid,
  sequence,
  previousSequence,
  starts,
  ends,
  location,
}: IcsSummaryProps) {
  const rows: Array<[string, React.ReactNode]> = [
    ["Method", method],
    [
      "UID",
      <span key="uid" className="font-mono text-xs break-all">
        {uid}
      </span>,
    ],
    [
      "Sequence",
      previousSequence !== undefined ? `${sequence} (was ${previousSequence})` : String(sequence),
    ],
    ["Starts", starts],
    ["Ends", ends],
    ["Location", location],
  ];
  return (
    <table className="w-full text-sm">
      <caption className="pb-2 text-left text-sm font-medium">What&apos;s inside</caption>
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k} className="border-t border-rule">
            <th
              scope="row"
              className="w-24 py-1 pr-3 text-left align-top font-normal text-ink-muted"
            >
              {k}
            </th>
            <td className="py-1 align-top">{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
