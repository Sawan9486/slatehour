// Better Auth, configured once for the app (src/lib/auth/server.ts) and for tests, which pass
// their own pool and magic-link sender. Decisions:
// - Telemetry off here and with BETTER_AUTH_TELEMETRY=0.
// - Sessions in Postgres, no cookie cache (signing out ends a session at once), no refresh,
//   8 hours. No IP address or browser string stored (cleared here, refused by a check).
// - Only the endpoints in allowedEndpoints exist: everything else is 404 here and at the route.
// - Rate limits on in every environment, in Postgres, with strict rules for signing in.
// - The secret and base URL are always passed in, never read from the environment by Better Auth.

import { betterAuth } from "better-auth/minimal";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { magicLink } from "better-auth/plugins/magic-link";
import { drizzle } from "drizzle-orm/node-postgres";
import type pg from "pg";
import { accounts, authRateLimits, sessions, users, verifications } from "@/lib/db/schema";
import { DEMO_SIGN_IN_PATH, demoSignIn } from "./demo-sign-in";
import { CLIENT_IP_HEADER } from "./client-ip";
import { sameAddress, type MagicLinkSender } from "./magic-link-sender";
import { AFTER_SIGN_IN, safeNextPath } from "./redirect";

export const AUTH_BASE_PATH = "/api/auth";
export const SESSION_HOURS = 8;
export const MAGIC_LINK_MINUTES = 10;
/** Where a magic-link request for any address but OWNER_INBOX goes: stored, never sent. */
export const REFUSED_ADDRESS = "refused@slatehour.invalid";

export type AuthFeatures = { demo: boolean; magicLink: boolean };

/** "METHOD /path" for every endpoint that may answer. Everything else is 404. */
export function allowedEndpoints(features: AuthFeatures): Set<string> {
  const list = ["GET /get-session", "POST /sign-out"];
  if (features.demo) list.push(`POST ${DEMO_SIGN_IN_PATH}`);
  if (features.magicLink) list.push("POST /sign-in/magic-link", "GET /magic-link/verify");
  return new Set(list);
}

export type AuthConfig = {
  pool: pg.Pool;
  appUrl: string;
  secret: string;
  demoMode: boolean;
  magicLink: null | {
    ownerInbox: string;
    send: MagicLinkSender;
    /** Runs the send after the response (the app passes Next's after()); default: unawaited. */
    schedule?: (task: () => Promise<void>) => void;
  };
};

const backgroundTask = (task: () => Promise<void>) => {
  void task();
};

export function authOptions(config: AuthConfig) {
  if (config.secret.length < 32) throw new Error("The auth secret must be 32+ characters.");
  const appUrl = new URL(config.appUrl);
  const features: AuthFeatures = { demo: config.demoMode, magicLink: config.magicLink !== null };
  const allowedPaths = new Set([...allowedEndpoints(features)].map((e) => e.split(" ")[1]!));
  const magic = config.magicLink;
  const schedule = magic?.schedule ?? backgroundTask;

  const db = drizzle({ client: config.pool });

  return {
    appName: "Slatehour",
    baseURL: appUrl.origin,
    basePath: AUTH_BASE_PATH,
    secret: config.secret,
    trustedOrigins: [appUrl.origin],
    telemetry: { enabled: false },
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: users,
        session: sessions,
        account: accounts,
        verification: verifications,
        rateLimit: authRateLimits,
      },
    }),
    emailAndPassword: { enabled: false },
    account: { accountLinking: { enabled: false } },
    user: { changeEmail: { enabled: false }, deleteUser: { enabled: false } },
    session: {
      expiresIn: SESSION_HOURS * 3600,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
    },
    rateLimit: {
      enabled: true,
      storage: "database" as const,
      window: 60,
      max: 60,
      customRules: {
        [DEMO_SIGN_IN_PATH]: { window: 60, max: 10 },
        "/sign-in/magic-link": { window: 600, max: 3 },
        "/magic-link/verify": { window: 600, max: 10 },
        "/sign-out": { window: 60, max: 20 },
        "/get-session": { window: 60, max: 120 },
      },
    },
    advanced: {
      cookiePrefix: "slatehour",
      useSecureCookies: appUrl.protocol === "https:",
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax" as const, path: "/" },
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
      database: { generateId: "uuid" as const },
    },
    databaseHooks: {
      session: {
        create: {
          // Never keep a visitor's IP address or browser string (sessions_no_tracking_check).
          before: async (session: Record<string, unknown>) => ({
            data: { ...session, ipAddress: null, userAgent: null },
          }),
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // Second fence behind the route's allowlist; also covers server calls through auth.api.
        if (!allowedPaths.has(ctx.path)) throw new APIError("NOT_FOUND");
        if (ctx.path === "/sign-in/magic-link" && magic) {
          const body = (ctx.body ?? {}) as Record<string, unknown>;
          const email = typeof body.email === "string" ? body.email : "";
          return {
            context: {
              body: {
                // Any address but OWNER_INBOX is swapped for one that is never sent to, so known,
                // unknown and refused addresses take the same path and get the same answer, and
                // a visitor's address is never stored.
                email: sameAddress(email, magic.ownerInbox) ? email : REFUSED_ADDRESS,
                callbackURL: safeNextPath(body.callbackURL),
                // Better Auth adds ?error=<code>; the sign-in page shows one message for any.
                errorCallbackURL: `/signin?next=${encodeURIComponent(safeNextPath(body.callbackURL))}`,
              },
            },
          };
        }
        return undefined;
      }),
    },
    plugins: [
      ...(config.demoMode ? [demoSignIn()] : []),
      ...(magic
        ? [
            magicLink({
              storeToken: "hashed",
              disableSignUp: true,
              expiresIn: MAGIC_LINK_MINUTES * 60,
              sendMagicLink: async ({ email, url }) => {
                if (sameAddress(email, REFUSED_ADDRESS)) return;
                schedule(async () => {
                  try {
                    await magic.send({ to: email, url });
                  } catch (error) {
                    // The name only: never the link or the token.
                    console.error(
                      `Magic link not sent (${error instanceof Error ? error.name : "error"}).`,
                    );
                  }
                });
              },
            }),
          ]
        : []),
    ],
  };
}

export function createAuth(config: AuthConfig) {
  return betterAuth(authOptions(config));
}

export type Auth = ReturnType<typeof createAuth>;

export { AFTER_SIGN_IN };
