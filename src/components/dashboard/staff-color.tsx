// The five staff colours as classes (DESIGN.md section 3). Never the only signal: the name is
// always beside a swatch, and a booking's status is a word or an icon.
import { cn } from "@/lib/cn";

const SWATCH = ["bg-staff-1", "bg-staff-2", "bg-staff-3", "bg-staff-4", "bg-staff-5"];
const BLOCK = [
  "border-l-staff-1 bg-staff-1-wash",
  "border-l-staff-2 bg-staff-2-wash",
  "border-l-staff-3 bg-staff-3-wash",
  "border-l-staff-4 bg-staff-4-wash",
  "border-l-staff-5 bg-staff-5-wash",
];

export const staffBlock = (color: number) => BLOCK[color % BLOCK.length]!;

export function StaffSwatch({ color, className }: { color: number; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block size-3 shrink-0 rounded-sm",
        SWATCH[color % SWATCH.length],
        className,
      )}
    />
  );
}
