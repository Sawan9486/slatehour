// Shared by the TypeScript scripts. Never prints a URL: it holds a password.
import { connectionTarget } from "../src/lib/db/connection-target.ts";

export function requireUrl(name: "DATABASE_URL" | "DATABASE_ADMIN_URL"): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(
      `${name} is not set. Locally, run this through pnpm with-db, or pnpm with-owner-db for the owner URL.`,
    );
    process.exit(1);
  }
  return value;
}

// From what pg will really use, not the URL's host and path (see connection-target.ts).
export function databaseName(url: string): string {
  return connectionTarget(url).database;
}

export function databaseHost(url: string): string {
  return connectionTarget(url).host;
}
