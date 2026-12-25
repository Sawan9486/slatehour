// pnpm razorpay:pay (the Checkout half of the check): a local-only page on 127.0.0.1:3299 that pays a
// $5.00 USD test order in Razorpay Checkout with an international test card and then refunds it.
// Not part of the Next.js app or its build. Run it, then open http://localhost:3299
//
// The terminal shows each step (IDs and statuses, never keys). Ctrl-C stops it.
import { KeyInputError } from "./lib/env-file.ts";
import { credentialsFrom } from "./lib/razorpay-api.ts";
import { createPayServer } from "./lib/pay-server.ts";

const port = Number(process.env.RAZORPAY_PAY_PORT ?? 3299);
let creds;
try {
  creds = credentialsFrom(process.env);
} catch (error) {
  console.error(error instanceof KeyInputError ? error.message : "Could not read the keys.");
  process.exit(2);
}
const server = createPayServer(creds);
server.listen(port, "127.0.0.1", () => {
  console.log(`Open http://localhost:${port} (test mode). Ctrl-C stops the server.`);
});
process.on("SIGINT", () => server.close(() => process.exit(0)));
