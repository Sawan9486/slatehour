import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "./page-header";

/** A dashboard section whose screens aren't built yet. */
export function NotBuilt({ title, line }: { title: string; line: string }) {
  return (
    <main id="main">
      <PageHeader title={title} />
      <div className="px-4 py-10 md:px-8">
        <EmptyState title={`${title} isn't built yet`}>
          <p className="text-sm text-ink-muted">{line}</p>
        </EmptyState>
      </div>
    </main>
  );
}
