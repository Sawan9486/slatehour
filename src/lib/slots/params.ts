// Query parameters of GET /api/t/{slug}/availability (ARCHITECTURE.md section 5), checked with
// Zod. Unknown or repeated parameters are refused rather than ignored, so every accepted URL
// means one thing (and is one cache key). Names are held in Maps until known, so a name such as
// `__proto__` or `constructor` is just another unknown parameter.

import { DateTime, IANAZone } from "luxon";
import { z } from "zod";

export const MAX_RANGE_DAYS = 14;
export const MIN_YEAR = 2000;
export const MAX_YEAR = 2100;

const date = z
  .string({ error: "Required: YYYY-MM-DD." })
  .regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Use YYYY-MM-DD." })
  .refine((d) => DateTime.fromISO(d, { zone: "UTC" }).isValid, { error: "Not a real date." })
  // Far-off years only break date arithmetic and Postgres; nobody books them.
  .refine((d) => d >= `${MIN_YEAR}-01-01` && d <= `${MAX_YEAR}-12-31`, {
    error: `Use a year from ${MIN_YEAR} to ${MAX_YEAR}.`,
  });

const schema = z
  .strictObject({
    serviceId: z.uuid({ error: "Not a service ID." }),
    staffId: z
      .union([z.literal("any"), z.uuid()], { error: 'Use a staff ID or "any".' })
      .default("any"),
    from: date,
    to: date,
    tz: z
      .string()
      .max(64)
      .refine((zone) => IANAZone.isValidZone(zone), { error: "Not a time zone." })
      .optional(),
  })
  .superRefine((p, ctx) => {
    const from = DateTime.fromISO(p.from, { zone: "UTC" });
    const to = DateTime.fromISO(p.to, { zone: "UTC" });
    const days = to.diff(from, "days").days + 1;
    if (days < 1)
      ctx.addIssue({ code: "custom", path: ["to"], message: "Must not be before from." });
    else if (days > MAX_RANGE_DAYS) {
      ctx.addIssue({ code: "custom", path: ["to"], message: `At most ${MAX_RANGE_DAYS} days.` });
    }
  });

export type AvailabilityParams = z.output<typeof schema>;

export type ParamsResult =
  { ok: true; params: AvailabilityParams } | { ok: false; fieldErrors: Record<string, string[]> };

const KNOWN = new Set(Object.keys(schema.shape));

export function parseAvailabilityParams(search: URLSearchParams): ParamsResult {
  const fieldErrors = new Map<string, string[]>();
  const fail = (key: string, message: string) => {
    const list = fieldErrors.get(key);
    if (list) list.push(message);
    else fieldErrors.set(key, [message]);
  };
  // Only known names reach a plain object.
  const raw: Partial<Record<string, string>> = {};
  for (const key of new Set(search.keys())) {
    if (!KNOWN.has(key)) {
      fail(key, "Unknown parameter.");
      continue;
    }
    const values = search.getAll(key);
    if (values.length > 1) fail(key, "Give this once.");
    raw[key] = values[0];
  }
  const parsed = schema.safeParse(raw);
  if (parsed.success && fieldErrors.size === 0) return { ok: true, params: parsed.data };
  for (const issue of parsed.error?.issues ?? []) {
    const keys = issue.code === "unrecognized_keys" ? issue.keys : [String(issue.path[0] ?? "")];
    for (const key of keys) {
      fail(key, issue.code === "unrecognized_keys" ? "Unknown parameter." : issue.message);
    }
  }
  // fromEntries defines own properties, so "__proto__" is an ordinary key in the JSON answer.
  return { ok: false, fieldErrors: Object.fromEntries(fieldErrors) };
}
