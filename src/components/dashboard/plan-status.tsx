import type { ReactNode } from "react";
import { Badge, type BadgeTone } from "@/components/ui/badge";

export type PlanStatusProps = {
  badge: { tone: BadgeTone; label: string };
  facts: { label: string; value: ReactNode }[];
  /** A payment problem and its fix, above the facts. */
  problem?: ReactNode;
  /** Cancel, under the facts. */
  action?: ReactNode;
};

/** The subscription as it stands (PRD F16.3): a ruled list of facts, not a card. */
export function PlanStatus({ badge, facts, problem, action }: PlanStatusProps) {
  return (
    <div className="flex max-w-prose flex-col gap-4">
      {problem}
      <dl className="grid grid-cols-[auto_1fr] border-t border-rule text-sm">
        <dt className="border-b border-rule py-3 pr-6 text-ink-muted">Status</dt>
        <dd className="border-b border-rule py-3">
          <Badge tone={badge.tone}>{badge.label}</Badge>
        </dd>
        {facts.map((f) => (
          <div key={f.label} className="contents">
            <dt className="border-b border-rule py-3 pr-6 text-ink-muted">{f.label}</dt>
            <dd className="num border-b border-rule py-3">{f.value}</dd>
          </div>
        ))}
      </dl>
      {action}
    </div>
  );
}
