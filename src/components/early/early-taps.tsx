import { headers } from "next/headers";
import { EarlyReplay } from "./early-replay";
import { EARLY_SCRIPT } from "./script";

/**
 * Keeps taps made before the page's scripts are ready (./script.ts). Goes ahead of the controls,
 * in pages made per request: the script needs the request's nonce (lib/security/csp.ts).
 */
export async function EarlyTaps() {
  const nonce = /'nonce-([^']+)'/.exec((await headers()).get("content-security-policy") ?? "")?.[1];
  return (
    <>
      {/* The browser hides a nonce from scripts, so React would see a difference. */}
      <script
        nonce={nonce}
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: EARLY_SCRIPT }}
      />
      <EarlyReplay />
    </>
  );
}
