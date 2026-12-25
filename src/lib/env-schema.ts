import { z } from "zod";
import { BILLING_DEFAULTS } from "./billing/defaults";

// Schema and parser for src/env.ts. Every variable from docs/ARCHITECTURE.md section 7.
// Required: NEXT_PUBLIC_APP_URL, DATABASE_URL and BETTER_AUTH_SECRET. Razorpay and
// job secrets are checked where they are used. RESEND_API_KEY stays optional for good.
// DATABASE_ADMIN_URL stays optional: only migrations and the seed use it, never the app (lint
// keeps it out of src/app).
// Error messages name the variable and never echo its value.

const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const optionalString = z.preprocess(blankToUndefined, z.string().optional());
const planId = z.preprocess(
  blankToUndefined,
  z
    .string()
    .regex(/^plan_[A-Za-z0-9]{6,40}$/, { error: "must be a Razorpay plan ID (plan_…)" })
    .optional(),
);
/** A whole amount in the currency's smallest unit; Razorpay's minimum plan amount is 100. */
const minorAmount = (fallback: number) =>
  z.preprocess(
    blankToUndefined,
    z.coerce.number().int().min(100).max(100_000_000).default(fallback),
  );

const schema = z
  .object({
    NEXT_PUBLIC_APP_URL: z.preprocess(
      blankToUndefined,
      z
        .string({ error: "is required (the base URL for every link, e.g. http://localhost:3000)" })
        .url({ error: "must be a full URL such as https://slatehour.vercel.app" }),
    ),
    // Only checked for shape here: `next build` must work without a running database.
    DATABASE_URL: z.preprocess(
      blankToUndefined,
      z
        .string({ error: "is required (Postgres as slatehour_app; locally use pnpm with-db)" })
        .regex(/^postgres(ql)?:\/\/\S+$/, { error: "must be a postgres:// URL" }),
    ),
    DATABASE_ADMIN_URL: optionalString,
    // Passed to Better Auth explicitly, so its built-in development secret can never be used.
    BETTER_AUTH_SECRET: z.preprocess(
      blankToUndefined,
      z
        .string({ error: "is required (32+ random characters; locally pnpm db:up makes one)" })
        .min(32, { error: "must be at least 32 characters" }),
    ),
    // Telemetry stays off. The config also sets telemetry: { enabled: false }.
    BETTER_AUTH_TELEMETRY: z.preprocess(
      blankToUndefined,
      z.enum(["0"], { error: "must be 0 (telemetry stays off) or unset" }).default("0"),
    ),
    NODE_ENV: optionalString,
    EMAIL_DELIVERY: z.preprocess(
      blankToUndefined,
      z
        .enum(["outbox", "owner-copy"], { error: 'must be "outbox" or "owner-copy"' })
        .default("outbox"),
    ),
    OWNER_INBOX: z.preprocess(
      blankToUndefined,
      z.string().email({ error: "must be an email address" }).optional(),
    ),
    RESEND_API_KEY: optionalString,
    EMAIL_FROM: optionalString,
    // Trimmed first, so " rzp_live_…" can't slip past. Only rzp_test_ keys are allowed: a live
    // key (in any letter case) gets its own message, anything else a second one.
    RAZORPAY_KEY_ID: z.preprocess(
      (v) => (typeof v === "string" ? blankToUndefined(v.trim()) : v),
      z
        .string()
        .superRefine((v, ctx) => {
          if (v.toLowerCase().startsWith("rzp_live_")) {
            ctx.addIssue({
              code: "custom",
              message:
                "is a live key. Slatehour runs in Razorpay test mode only: use an rzp_test_ key",
            });
          } else if (!v.startsWith("rzp_test_")) {
            ctx.addIssue({
              code: "custom",
              message: "must be a Razorpay test key, starting rzp_test_",
            });
          }
        })
        .optional(),
    ),
    RAZORPAY_KEY_SECRET: optionalString,
    RAZORPAY_WEBHOOK_SECRET: optionalString,
    // Tests only: the browser tests point the adapter at a fake Razorpay on this machine. Anything
    // but a loopback http(s) URL is refused, so a deployment can't send keys anywhere else.
    RAZORPAY_API_URL: z.preprocess(
      blankToUndefined,
      z
        .string()
        .url({ error: "must be a URL" })
        .refine(
          (v) => {
            const u = new URL(v);
            return ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname);
          },
          { error: "is for tests only and must point at this machine (127.0.0.1 or localhost)" },
        )
        .optional(),
    ),
    RAZORPAY_PLAN_STUDIO: planId,
    RAZORPAY_PLAN_PRACTICE: planId,
    // The test plans' currency and monthly amounts in its smallest unit (PRD section 13 item 6):
    // INR here, because this Razorpay account refuses USD plans. An account with USD plans sets
    // these and needs no code change. scripts/razorpay-setup.ts creates the plans from them.
    BILLING_CURRENCY: z.preprocess(
      blankToUndefined,
      z
        .string()
        .regex(/^[A-Z]{3}$/, { error: "must be a three-letter currency code, such as INR" })
        .default(BILLING_DEFAULTS.currency),
    ),
    BILLING_AMOUNT_STUDIO: minorAmount(BILLING_DEFAULTS.studio),
    BILLING_AMOUNT_PRACTICE: minorAmount(BILLING_DEFAULTS.practice),
    // The public repository, for the "Source on GitHub" link on the home page. Optional.
    REPO_URL: z.preprocess(
      blankToUndefined,
      z
        .string()
        .regex(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/, {
          error: "must be https://github.com/{owner}/{repository}",
        })
        .optional(),
    ),
    CRON_SECRET: z.preprocess(
      blankToUndefined,
      z.string().min(32, { error: "must be at least 32 characters" }).optional(),
    ),
    TOKEN_PEPPER: optionalString,
    BLOB_READ_WRITE_TOKEN: optionalString,
    // Tests only: a folder that stands in for the upload store. Refused below for a real address.
    UPLOADS_DIR: optionalString,
    DEMO_MODE: z.preprocess(
      blankToUndefined,
      z
        .enum(["true", "false"], { error: 'must be "true" or "false"' })
        .default("false")
        .transform((v) => v === "true"),
    ),
  })
  .superRefine((env, ctx) => {
    // Cookies are Secure only on https, so production must be https except on this machine
    // (the browser tests run a production build on http://localhost).
    const app = new URL(env.NEXT_PUBLIC_APP_URL);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(app.hostname);
    if (env.NODE_ENV === "production" && app.protocol !== "https:" && !local) {
      ctx.addIssue({
        code: "custom",
        path: ["NEXT_PUBLIC_APP_URL"],
        message: "must use https in production (http only on localhost)",
      });
    }
    if (env.UPLOADS_DIR && !local) {
      ctx.addIssue({
        code: "custom",
        path: ["UPLOADS_DIR"],
        message: "is for tests only and needs a localhost NEXT_PUBLIC_APP_URL",
      });
    }
    if (env.EMAIL_DELIVERY === "owner-copy" && !env.OWNER_INBOX) {
      ctx.addIssue({
        code: "custom",
        path: ["OWNER_INBOX"],
        message:
          "is required when EMAIL_DELIVERY is owner-copy (the only address copies may go to)",
      });
    }
  });

export type Env = z.infer<typeof schema>;

export class EnvError extends Error {
  readonly problems: string[];

  constructor(problems: string[]) {
    super(
      `Invalid environment variables:\n${problems.map((p) => `  - ${p}`).join("\n")}\n` +
        "See .env.example for what each one is for.",
    );
    this.name = "EnvError";
    this.problems = problems;
  }
}

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    // Build messages from the path and our own text only, so no value can leak into logs.
    const problems = result.error.issues.map((issue) => {
      const name = issue.path.join(".") || "environment";
      return `${name} ${issue.message}`;
    });
    throw new EnvError(problems);
  }
  return result.data;
}
