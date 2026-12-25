import { cn } from "@/lib/cn";
import { Icon } from "@/components/ui/icon";
import { Clock } from "@/components/ui/icons";

/** Not a landmark: a page may show more than one. Set like the back of an appointment card. Inside the window it turns to the warning wash. */
export function PolicyCard({
  policyLine,
  depositLine,
  insideWindow,
  windowHours,
  phone,
}: {
  policyLine: string;
  depositLine?: string;
  insideWindow?: { startsIn: string };
  windowHours: number;
  phone: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 border border-rule p-5",
        insideWindow ? "border-warning bg-warning-wash" : "bg-paper-raised",
      )}
    >
      <p className="font-display text-lg">Changes and cancellations</p>
      {insideWindow ? (
        <p className="flex items-start gap-2 text-sm">
          <span className="flex h-5 items-center text-warning">
            <Icon icon={Clock} />
          </span>
          <span>
            Your appointment starts in {insideWindow.startsIn}, inside the {windowHours}-hour
            window. To change it, call{" "}
            <a
              href={`tel:${phone.replace(/\D/g, "")}`}
              className="num font-medium whitespace-nowrap underline underline-offset-4"
            >
              {phone}
            </a>
            .
          </span>
        </p>
      ) : null}
      <p className="text-sm text-ink">{policyLine}</p>
      {depositLine ? (
        <p className="border-t border-rule pt-3 text-sm text-ink-muted">{depositLine}</p>
      ) : null}
    </div>
  );
}
