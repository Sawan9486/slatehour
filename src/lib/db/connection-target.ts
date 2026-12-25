// Where a connection URL really goes. pg reads host, port, user and more from the query string
// too (postgres://u:p@localhost/db?host=remote.example connects to remote.example), and falls
// back to PG* variables for anything missing, so guards ask pg instead of parsing the URL.
// Builds a client object without connecting.

import pg from "pg";

export type ConnectionTarget = { host: string; port: number; database: string; user: string };

export function connectionTarget(url: string): ConnectionTarget {
  const c = new pg.Client({ connectionString: url });
  return {
    host: String(c.host ?? ""),
    port: Number(c.port),
    database: String(c.database ?? ""),
    user: String(c.user ?? ""),
  };
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/** Loopback, or a Unix socket directory (a path), on this machine. */
export function isLocalHost(host: string): boolean {
  return LOCAL_HOSTS.has(host.toLowerCase()) || host.startsWith("/");
}
