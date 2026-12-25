import { cn } from "@/lib/cn";
import { Icon } from "@/components/ui/icon";
import { TriangleAlert } from "@/components/ui/icons";

export type JobLineProps =
  | { job: string; state: "recent"; ranAgo: string; detail?: string }
  | { job: string; state: "late"; ranAgo: string; helpHref: string }
  | { job: string; state: "never" };

/** One line per scheduled job, so a visitor can see the schedule working (or not). */
export function JobLine(props: JobLineProps) {
  return (
    <p
      className={cn(
        "flex items-start gap-x-1 text-xs",
        props.state === "late" ? "text-warning" : "text-ink-muted",
      )}
    >
      {props.state === "late" ? <Icon icon={TriangleAlert} size={16} className="shrink-0" /> : null}
      <span>
        {props.job}
        {props.state === "never" ? ": not run yet" : ` ran ${props.ranAgo}`}
        {props.state === "recent" && props.detail ? <> &middot; {props.detail}</> : null}
        {props.state === "late" ? (
          <>
            . Schedule may be paused.{" "}
            <a href={props.helpHref} className="underline underline-offset-2">
              How to restart it
            </a>
          </>
        ) : null}
      </span>
    </p>
  );
}
