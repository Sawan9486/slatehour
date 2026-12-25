// Our own Better Auth plugin: POST /sign-in/demo with { account: "dana" | "marisol" | "hannah" }.
// Registered only when DEMO_MODE=true. Never takes an email or an ID: only one of three fixed
// keys, and it signs in only the seeded user whose ID and email both match that key.

import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, formCsrfMiddleware } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { z } from "zod";
import { DEMO_ACCOUNT_KEYS, DEMO_ACCOUNTS } from "./demo-accounts";

export const DEMO_SIGN_IN_PATH = "/sign-in/demo";

export const demoSignIn = () =>
  ({
    id: "slatehour-demo-sign-in",
    endpoints: {
      signInDemo: createAuthEndpoint(
        DEMO_SIGN_IN_PATH,
        {
          method: "POST",
          requireHeaders: true,
          use: [formCsrfMiddleware],
          body: z.object({ account: z.enum(DEMO_ACCOUNT_KEYS) }).strict(),
        },
        async (ctx) => {
          const account = DEMO_ACCOUNTS[ctx.body.account];
          const user = await ctx.context.internalAdapter.findUserById(account.userId);
          if (!user || user.email.toLowerCase() !== account.email) {
            throw new APIError("UNAUTHORIZED", {
              message: "This demo account isn't set up. Reseed the demo.",
            });
          }
          const session = await ctx.context.internalAdapter.createSession(user.id);
          if (!session) throw new APIError("INTERNAL_SERVER_ERROR");
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ ok: true });
        },
      ),
    },
  }) satisfies BetterAuthPlugin;
