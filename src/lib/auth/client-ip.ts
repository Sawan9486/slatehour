// Which client address the auth rate limits count. Better Auth reads one header we choose; our
// route handler removes any value a visitor sent in it and sets it from a source we trust:
//
// - On Vercel: x-vercel-forwarded-for, which Vercel sets itself. Its docs say external IPs are
//   not forwarded in x-forwarded-for "to prevent IP spoofing" and that x-vercel-forwarded-for is
//   the one a proxy in front can't overwrite. (Recheck on the deployed app: send a
//   made-up value and see that the limit still counts the real address.)
// - On this machine (app URL on localhost): x-forwarded-for if it holds exactly one address.
//   `next start` only fills it in when it's missing, so here a client can choose it; that is the
//   developer and the browser tests, which give each test its own address.
// - Anywhere else: nothing. Better Auth then puts every request in one shared bucket per path,
//   which is strict, never generous.

import { isIP } from "node:net";

export const CLIENT_IP_HEADER = "x-slatehour-client-ip";

export type IpSource = "vercel" | "local" | "none";

export function ipSourceFor(env: { VERCEL?: string | undefined }, appUrl: URL): IpSource {
  if (env.VERCEL === "1") return "vercel";
  if (["localhost", "127.0.0.1", "[::1]"].includes(appUrl.hostname)) return "local";
  return "none";
}

function single(value: string | null): string | null {
  if (!value) return null;
  const parts = value.split(",").map((p) => p.trim());
  return parts.length === 1 && isIP(parts[0]!) ? parts[0]! : null;
}

export function clientIp(headers: Headers, source: IpSource): string | null {
  if (source === "vercel") return single(headers.get("x-vercel-forwarded-for"));
  if (source === "local") return single(headers.get("x-forwarded-for"));
  return null;
}

/** Copy of the headers with our client-IP header set only from the trusted source. */
export function withTrustedClientIp(headers: Headers, source: IpSource): Headers {
  const out = new Headers(headers);
  out.delete(CLIENT_IP_HEADER);
  const ip = clientIp(headers, source);
  if (ip) out.set(CLIENT_IP_HEADER, ip);
  return out;
}
