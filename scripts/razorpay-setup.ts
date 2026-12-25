// pnpm razorpay:setup: finds or creates the Studio and Practice test plans, each
// noted app=slatehour, and writes their IDs to .env.local as RAZORPAY_PLAN_STUDIO and
// RAZORPAY_PLAN_PRACTICE (every other line kept). Test keys only; prints plan IDs and amounts,
// never a key. Safe to run again: it finds its own plans and creates nothing new.
import { resolve } from "node:path";
import { BILLING_DEFAULTS } from "../src/lib/billing/defaults.ts";
import { KeyInputError, writeEnvValues } from "./lib/env-file.ts";
import { credentialsFrom, describe } from "./lib/razorpay-api.ts";
import { ensurePlans, planSpecs } from "./lib/razorpay-setup.ts";

let creds;
let specs;
try {
  creds = credentialsFrom(process.env);
  specs = planSpecs(process.env, BILLING_DEFAULTS);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not read the settings.");
  process.exit(2);
}
console.log("Razorpay plans for Slatehour, test mode. Looks only at plans noted app=slatehour.\n");
const result = await ensurePlans(creds, specs);
if (!result.ok) {
  console.error(`FAIL ${describe(result.error)}`);
  process.exit(1);
}
for (const o of result.data) {
  const spec = specs.find((s) => s.key === o.key)!;
  console.log(
    `${o.created ? "created" : "found  "} ${o.key.padEnd(8)} ${o.id}  ${spec.amount} ${spec.currency} a month`,
  );
}
const ids = Object.fromEntries(
  result.data.map((o) => [`RAZORPAY_PLAN_${o.key.toUpperCase()}`, o.id]),
);
try {
  writeEnvValues(resolve(".env.local"), ids);
} catch (error) {
  console.error(error instanceof KeyInputError ? error.message : "Could not write .env.local.");
  process.exit(1);
}
console.log("\nWrote RAZORPAY_PLAN_STUDIO and RAZORPAY_PLAN_PRACTICE to .env.local.");
