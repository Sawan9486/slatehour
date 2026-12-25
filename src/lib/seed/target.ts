// The seed deletes and rewrites demo tenants, so by default it only touches a database on this
// machine. A remote one (the deployed Neon database) needs --allow-remote.

import { connectionTarget, isLocalHost } from "@/lib/db/connection-target";

export class SeedTargetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SeedTargetError";
  }
}

/** Decides from the host pg will really use, query parameters and PG* variables included. */
export function assertSeedTarget(url: string, allowRemote: boolean): void {
  let host: string;
  try {
    new URL(url);
    host = connectionTarget(url).host;
  } catch {
    throw new SeedTargetError("DATABASE_ADMIN_URL is not a valid URL.");
  }
  if (!isLocalHost(host) && !allowRemote) {
    throw new SeedTargetError(
      `Refusing to seed a database on ${host || "an unknown host"}: it isn't on this machine. Pass --allow-remote if you mean it.`,
    );
  }
}

export function parseSeedDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
    throw new SeedTargetError(`--today must be a date as YYYY-MM-DD, got "${value}".`);
  }
  return value;
}
