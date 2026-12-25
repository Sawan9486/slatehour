// Looks for secrets where they must never be: the files a browser gets (.next/static) and every
// version of every file in git. Compares with the real values on this machine (.local/, and the
// environment, which `pnpm check:secrets` fills like the razorpay scripts) and with the shapes of
// common keys. Prints file and variable names only, never a value. Run it after a build.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const secrets = new Map();
const dir = path.join(root, ".local");
if (existsSync(dir)) {
  for (const f of readdirSync(dir))
    secrets.set(`.local/${f}`, readFileSync(path.join(dir, f), "utf8").trim());
}
// Public by design: Checkout gets the key ID, and a plan ID opens nothing.
const PUBLIC =
  /^(NEXT_PUBLIC_.*|RAZORPAY_KEY_ID|RAZORPAY_PLAN_.*|BILLING_.*|DEMO_MODE|EMAIL_.*|BETTER_AUTH_TELEMETRY|REPO_URL)$/;
for (const [name, value] of Object.entries(process.env)) {
  const ours = /^(RAZORPAY|CRON|TOKEN|BETTER_AUTH|RESEND|BLOB|DATABASE|OWNER)_/.test(name);
  if (ours && !PUBLIC.test(name) && (value ?? "").length >= 12) secrets.set(name, value);
}
const SHAPES = {
  // The tests of the "no live keys" rule use made-up ones, all with FAKE or a run of one digit.
  "a live Razorpay key":
    /rzp_live_(?![A-Za-z0-9]*(?:FAKE|0000|1234|abc|secret|should|never))[A-Za-z0-9]{10,}/i,
  "a private key": /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  "a GitHub token": /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  "a Resend key": /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}/,
  "a Vercel Blob token": /vercel_blob_rw_[A-Za-z0-9_]{10,}/,
  "a remote database password": /postgres(?:ql)?:\/\/[^\s:/@]+:[^\s@]{8,}@[\w.-]+\.neon\.tech/,
};
const SERVER_NAMES =
  /RAZORPAY_KEY_SECRET|RAZORPAY_WEBHOOK_SECRET|BETTER_AUTH_SECRET|TOKEN_PEPPER|CRON_SECRET|DATABASE_URL/;

const problems = [];
function look(where, text, names = false) {
  for (const [name, value] of secrets)
    if (value && text.includes(value)) problems.push(`${where}: the value of ${name}`);
  for (const [name, re] of Object.entries(SHAPES))
    if (re.test(text)) problems.push(`${where}: ${name}`);
  if (names && SERVER_NAMES.test(text)) problems.push(`${where}: names a server-only variable`);
}

const statics = path.join(root, ".next/static");
let files = 0;
if (existsSync(statics)) {
  for (const f of readdirSync(statics, { recursive: true, encoding: "utf8" })) {
    if (!/\.(js|css|json|map|txt)$/.test(f)) continue;
    files += 1;
    look(`.next/static/${f}`, readFileSync(path.join(statics, f), "utf8"), true);
  }
}
const git = (args, input) => execFileSync("git", args, { cwd: root, input, maxBuffer: 1 << 30 });
const objects = git(["rev-list", "--all", "--objects"]).toString().trim().split("\n");
const names = new Map(objects.map((l) => [l.slice(0, 40), l.slice(41)]));
const kinds = git(
  ["cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"],
  [...names.keys()].join("\n"),
);
let blobs = 0;
for (const line of kinds.toString().trim().split("\n")) {
  const [id, type, size] = line.split(" ");
  if (type === "tree" || Number(size) > 5_000_000) continue;
  blobs += 1;
  look(
    `git ${id.slice(0, 10)} ${names.get(id) || type}`,
    git(["cat-file", type, id]).toString("latin1"),
  );
}
const tracked = git(["ls-files"])
  .toString()
  .split("\n")
  .filter((f) => /(^|\/)\.env(\.|$)|^\.local\//.test(f) && f !== ".env.example");
for (const f of tracked) problems.push(`tracked in git: ${f}`);

console.log(
  `Looked for ${secrets.size} values and ${Object.keys(SHAPES).length} shapes in ${files} browser files and ${blobs} git objects.`,
);
if (problems.length > 0) {
  console.error([...new Set(problems)].join("\n"));
  process.exit(1);
}
if (files === 0) {
  console.error("No build found, so the browser files weren't checked. Run pnpm build first.");
  process.exit(1);
}
console.log("None found.");
