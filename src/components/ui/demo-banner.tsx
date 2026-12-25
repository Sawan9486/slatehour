import { env } from "@/env";
import { Banner } from "./banner";

/** The thin demo notice at the top of every page in demo mode (PRD F18.1). */
export function DemoBanner() {
  if (!env.DEMO_MODE) return null;
  return (
    <aside aria-label="Demo notice">
      <Banner kind="demo">
        Demo with fictional businesses. No real payments. Emails go to the demo outbox, not to
        inboxes.
      </Banner>
    </aside>
  );
}
