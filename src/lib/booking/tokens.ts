// Manage tokens (docs/ARCHITECTURE.md section 8): 32 random bytes, base64url, only a peppered
// SHA-256 stored. Never log a token.

import { createHash, randomBytes } from "node:crypto";

export function newManageToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashManageToken(token: string, pepper: string): Buffer {
  return createHash("sha256").update(token).update(pepper).digest();
}

/**
 * A hash nobody holds the token for: the random bytes are thrown away. Seeded bookings use it,
 * so no seeded booking can be opened by a manage link (and the seed can't leak one).
 */
export function unusableTokenHash(): Buffer {
  return createHash("sha256").update(randomBytes(32)).digest();
}
