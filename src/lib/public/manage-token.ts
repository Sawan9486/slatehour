// The manage token from a URL, as its peppered hash. Anything not shaped like one of our tokens
// is refused before any lookup; the token itself is never logged.

import { env } from "@/env";
import { hashManageToken } from "@/lib/booking/tokens";
import { TOKEN_SHAPE } from "./booking-view";

export function tokenHashFromUrl(token: string): Buffer | null {
  const pepper = env.TOKEN_PEPPER;
  if (!pepper || !TOKEN_SHAPE.test(token)) return null;
  return hashManageToken(token, pepper);
}
