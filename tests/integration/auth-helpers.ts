// Shared by the sign-in integration tests: a Better Auth instance on the test database (app role),
// requests through the same route logic the app uses, and cookie handling.
import { allowedEndpoints, createAuth, type Auth, type AuthConfig } from "@/lib/auth/auth";
import type { IpSource } from "@/lib/auth/client-ip";
import { handleAuthRequest } from "@/lib/auth/route";
import type { Database } from "@/lib/db/client";

export const APP_URL = "http://localhost:3200";
export const APP_ORIGIN = APP_URL;
export const OWNER_INBOX = "owner-inbox@example.com";
export const TEST_SECRET = "integration-test-secret-0123456789abcdef";

export type Sent = { to: string; url: string };

export function testAuth(app: Database, overrides: Partial<AuthConfig> = {}) {
  const sent: Sent[] = [];
  const config: AuthConfig = {
    pool: app.pool,
    appUrl: APP_URL,
    secret: TEST_SECRET,
    demoMode: true,
    magicLink: {
      ownerInbox: OWNER_INBOX,
      send: async (m) => {
        sent.push(m);
      },
      schedule: (task) => void task(),
    },
    ...overrides,
  };
  const auth = createAuth(config);
  const features = { demo: config.demoMode, magicLink: config.magicLink !== null };
  return { auth, sent, config, features };
}

let ipCounter = 0;
/** A fresh test client address (TEST-NET-3), so rate limits don't spill between tests. */
export const freshIp = () => {
  ipCounter += 1;
  return `203.0.113.${(ipCounter % 250) + 1}`;
};

export type Call = {
  body?: unknown;
  cookie?: string;
  origin?: string | null;
  ip?: string;
  headers?: Record<string, string>;
  ipSource?: IpSource;
};

export function caller(auth: Auth, features: { demo: boolean; magicLink: boolean }) {
  return (method: string, path: string, call: Call = {}) => {
    const headers = new Headers(call.headers);
    if (call.origin !== null) headers.set("origin", call.origin ?? APP_ORIGIN);
    if (call.cookie) headers.set("cookie", call.cookie);
    headers.set("x-forwarded-for", call.ip ?? freshIp());
    if (call.body !== undefined) headers.set("content-type", "application/json");
    const request = new Request(`${APP_URL}/api/auth${path}`, {
      method,
      headers,
      body: call.body === undefined ? undefined : JSON.stringify(call.body),
    });
    return handleAuthRequest(request, {
      handler: auth.handler,
      appOrigin: APP_ORIGIN,
      allowed: allowedEndpoints(features),
      ipSource: call.ipSource ?? "local",
    });
  };
}

/** "name=value" of the session cookie a response set, or null. */
export function sessionCookie(response: Response): string | null {
  for (const c of response.headers.getSetCookie()) {
    const pair = c.split(";")[0]!;
    if (/session_token=/.test(pair) && !/=;?$/.test(pair) && pair.split("=")[1]) return pair;
  }
  return null;
}

export function setCookieHeader(response: Response): string {
  return response.headers.getSetCookie().find((c) => /session_token=/.test(c)) ?? "";
}

export async function sessionFor(auth: Auth, cookie: string) {
  return auth.api.getSession({ headers: new Headers({ cookie }) });
}
