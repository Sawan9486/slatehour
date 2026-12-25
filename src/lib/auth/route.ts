// What /api/auth/* does before Better Auth sees a request:
// 1. Only the allowlisted "METHOD /path" pairs exist (allowedEndpoints); the rest is 404, so a
//    Better Auth upgrade that adds an endpoint adds nothing here.
// 2. A POST must come from our own origin (Origin header). Better Auth checks too; this is a plain
//    second check that doesn't depend on cookies or Fetch Metadata.
// 3. The client address for rate limiting is set from a trusted source only (client-ip.ts).

import { AUTH_BASE_PATH } from "./auth";
import { withTrustedClientIp, type IpSource } from "./client-ip";

export type AuthRouteConfig = {
  handler: (request: Request) => Promise<Response>;
  appOrigin: string;
  allowed: ReadonlySet<string>;
  ipSource: IpSource;
};

const MAX_BODY_BYTES = 8 * 1024;

const notFound = () => new Response("Not Found", { status: 404 });
const json = (status: number, message: string) =>
  new Response(JSON.stringify({ message }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

export async function handleAuthRequest(
  request: Request,
  config: AuthRouteConfig,
): Promise<Response> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(`${AUTH_BASE_PATH}/`)) return notFound();
  const path = url.pathname.slice(AUTH_BASE_PATH.length);
  if (!config.allowed.has(`${request.method} ${path}`)) return notFound();

  let body: ArrayBuffer | undefined;
  if (request.method !== "GET" && request.method !== "HEAD") {
    if (request.headers.get("origin") !== config.appOrigin) {
      return json(403, "Cross-site request refused.");
    }
    body = await request.arrayBuffer();
    if (body.byteLength > MAX_BODY_BYTES) return json(413, "Request too large.");
  }

  return config.handler(
    new Request(url, {
      method: request.method,
      headers: withTrustedClientIp(request.headers, config.ipSource),
      body,
    }),
  );
}
