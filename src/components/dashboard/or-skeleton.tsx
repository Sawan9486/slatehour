import { Suspense, type ReactNode } from "react";

/** Long enough for a database that is awake, short enough not to feel like waiting. */
const PATIENCE_MS = 400;

/**
 * The page's content, or a skeleton first if it is slow. Usually the data is there at once and
 * the page is sent whole, with no flash of grey. When the free database has gone to sleep the
 * skeleton is sent after a moment and the content follows. Call it after the access check: once
 * anything is sent, the page can't answer 404 any more.
 */
export async function orSkeleton(
  content: Promise<Awaited<ReactNode>>,
  skeleton: ReactNode,
  patienceMs = PATIENCE_MS,
): Promise<ReactNode> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const enough = new Promise<"slow">((resolve) => {
    timer = setTimeout(() => resolve("slow"), patienceMs);
  });
  try {
    // A failure within that time is thrown here, so it still gets its own status.
    const first = await Promise.race([content.then((node) => ({ node })), enough]);
    if (first !== "slow") return first.node;
  } finally {
    clearTimeout(timer);
  }
  return <Suspense fallback={skeleton}>{content}</Suspense>;
}
