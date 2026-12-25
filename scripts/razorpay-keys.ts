// pnpm razorpay:keys: asks for the Razorpay TEST key ID and key secret in a real terminal.
// Input is hidden and nothing is echoed: no values, no lengths. Writes them to
// .env.local (git-ignored, mode 600, other lines unchanged), and a random RAZORPAY_WEBHOOK_SECRET
// if the file has none. Refuses a key ID that doesn't start rzp_test_.
//
// Other apps may use the same Razorpay account: regenerating a key would lock them out.
import path from "node:path";
import { KeyInputError, saveRazorpayKeys } from "./lib/env-file.ts";

// RAZORPAY_KEYS_FILE is for testing this script on a temporary file only.
const FILE =
  process.env.RAZORPAY_KEYS_FILE ?? path.resolve(import.meta.dirname, "..", ".env.local");

/** Reads one line from the terminal without showing it. Ctrl-C cancels. */
function askHidden(label: string): Promise<string> {
  const { stdin, stdout } = process;
  stdout.write(label);
  stdin.setRawMode(true);
  stdin.setEncoding("utf8");
  stdin.resume();
  return new Promise((resolve, reject) => {
    let value = "";
    const finish = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
    };
    function onData(chunk: string) {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          finish();
          resolve(value);
          return;
        }
        if (ch === "\u0003" || ch === "\u0004") {
          finish();
          reject(new KeyInputError("Cancelled. Nothing was written."));
          return;
        }
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else if (ch === "\u0015") value = "";
        else if (ch >= " ") value += ch;
      }
    }
    stdin.on("data", onData);
  });
}

if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.error(
    "Run this in a terminal so the keys stay hidden, e.g.:\n" +
      "  ssh -t <this machine> 'cd ~/projects/slatehour && pnpm razorpay:keys'\nNothing was written.",
  );
  process.exit(2);
}

console.log(
  "Razorpay TEST keys for Slatehour (Dashboard, Test Mode, Account & Settings, API Keys).",
);
console.log("Typing is hidden. Paste each one and press Enter.\n");
try {
  const keyId = await askHidden("Test key ID (rzp_test_...): ");
  const keySecret = await askHidden("Test key secret: ");
  const { generatedWebhookSecret } = saveRazorpayKeys(FILE, keyId, keySecret);
  console.log(
    `\nSaved RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to ${path.basename(FILE)} (mode 600).`,
  );
  console.log(
    generatedWebhookSecret
      ? "Generated a new RAZORPAY_WEBHOOK_SECRET there too (enter it in the Razorpay webhook later)."
      : "Kept the RAZORPAY_WEBHOOK_SECRET already there.",
  );
  console.log("Next: pnpm razorpay:check");
} catch (error) {
  console.error(
    error instanceof KeyInputError
      ? error.message
      : "Could not save the keys. Nothing was changed.",
  );
  process.exit(1);
}
