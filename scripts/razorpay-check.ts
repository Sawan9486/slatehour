// pnpm razorpay:check (the API half of the check): with the test keys from .env.local, creates one
// USD order, one USD plan and one subscription on it, and prints PASS or FAIL with Razorpay's
// error code and description. Never prints keys. Exit 1 if anything failed.
// Then pay and refund an order in Checkout: pnpm razorpay:pay.
import { KeyInputError } from "./lib/env-file.ts";
import { credentialsFrom } from "./lib/razorpay-api.ts";
import { report, runChecks } from "./lib/razorpay-check.ts";

let creds;
try {
  creds = credentialsFrom(process.env);
} catch (error) {
  console.error(error instanceof KeyInputError ? error.message : "Could not read the keys.");
  process.exit(2);
}
console.log("Razorpay check, test mode. Creates objects only, each noted app=slatehour.\n");
const steps = await runChecks(creds);
console.log(report(steps));
const failed = steps.filter((s) => s.outcome !== "PASS").length;
console.log(failed ? `\n${failed} step(s) did not pass.` : "\nAll passed. Next: pnpm razorpay:pay");
process.exit(failed ? 1 : 0);
