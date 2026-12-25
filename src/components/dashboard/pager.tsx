// Previous and next for a server-paged table. Plain links: every page has its own address.

import { buttonClasses } from "@/components/ui/button";

export function Pager({
  page,
  pages,
  hrefFor,
}: {
  page: number;
  pages: number;
  hrefFor: (page: number) => string;
}) {
  if (pages <= 1) return null;
  return (
    <nav aria-label="Pages" className="flex items-center justify-between text-sm">
      {page > 1 ? (
        <a href={hrefFor(page - 1)} rel="prev" className={buttonClasses("secondary", "sm")}>
          Previous
        </a>
      ) : (
        <span />
      )}
      <span className="num text-ink-muted">
        Page {page} of {pages}
      </span>
      {page < pages ? (
        <a href={hrefFor(page + 1)} rel="next" className={buttonClasses("secondary", "sm")}>
          Next
        </a>
      ) : (
        <span />
      )}
    </nav>
  );
}
