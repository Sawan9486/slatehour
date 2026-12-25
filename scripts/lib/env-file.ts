// The local env file for `pnpm razorpay:keys`: .env.local, which git ignores and
// Next.js loads. Writes only the lines it owns, keeps every other line as it was, and leaves the
// file at mode 600. Never prints a value; error messages name the variable, never its content.

import { randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  lstatSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";

export class KeyInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KeyInputError";
  }
}

/** A Razorpay test key ID. A live key is refused by name; anything else that isn't rzp_test_ too. */
export function checkKeyId(raw: string): string {
  const id = raw.trim();
  if (id.toLowerCase().startsWith("rzp_live_")) {
    throw new KeyInputError(
      "That is a live key (rzp_live_). Slatehour runs in Razorpay test mode only: use the key ID from Test Mode.",
    );
  }
  if (!id.startsWith("rzp_test_")) {
    throw new KeyInputError("The key ID must be a Razorpay test key, starting rzp_test_.");
  }
  if (!/^rzp_test_[A-Za-z0-9]{6,40}$/.test(id)) {
    throw new KeyInputError("The key ID has characters a Razorpay key ID doesn't have.");
  }
  return id;
}

/** The key secret: no test/live prefix to check, so only its shape. */
export function checkKeySecret(raw: string): string {
  const secret = raw.trim();
  if (!secret) throw new KeyInputError("The key secret is empty.");
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(secret)) {
    throw new KeyInputError(
      "The key secret has characters or a length a Razorpay key secret doesn't have.",
    );
  }
  return secret;
}

const NAME = /^[A-Z][A-Z0-9_]*$/;

function lineKey(line: string): string | null {
  const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
  return m ? m[1]! : null;
}

/** The value of `name` in env-file text, or null when it's missing or empty. Quotes are removed. */
export function readValue(text: string, name: string): string | null {
  let value: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    if (lineKey(line) !== name) continue;
    const raw = line.slice(line.indexOf("=") + 1).trim();
    const unquoted = /^(["'])(.*)\1$/.exec(raw)?.[2] ?? raw;
    value = unquoted === "" ? null : unquoted;
  }
  return value;
}

/**
 * Sets each variable: its existing line (every one, if it appears twice) is replaced in place,
 * keeping an `export ` prefix; a missing one is added at the end. Every other line, comments and
 * blank lines included, stays exactly as it was.
 */
export function setValues(text: string, values: Record<string, string>): string {
  for (const [name, value] of Object.entries(values)) {
    if (!NAME.test(name)) throw new Error("Bad variable name.");
    if (/[\s"'#$\\`]/.test(value)) throw new Error(`${name} has a character the file can't hold.`);
  }
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text === "" ? [] : text.split(/\r?\n/);
  const trailing = lines.length > 0 && lines[lines.length - 1] === "";
  if (trailing) lines.pop();
  const done = new Set<string>();
  const out = lines.map((line) => {
    const key = lineKey(line);
    if (key === null || !(key in values)) return line;
    done.add(key);
    const prefix = /^\s*export\s+/.test(line) ? "export " : "";
    return `${prefix}${key}=${values[key]}`;
  });
  for (const [name, value] of Object.entries(values)) {
    if (!done.has(name)) out.push(`${name}=${value}`);
  }
  return out.join(eol) + eol;
}

export type KeysResult = { generatedWebhookSecret: boolean };

/**
 * Writes the test key ID and secret to `file`, and a random RAZORPAY_WEBHOOK_SECRET when the file
 * has none. Refuses a symlink. Writes a temporary file at mode 600 and renames it over the old
 * one, so a failure leaves the old file whole.
 */
export function saveRazorpayKeys(file: string, keyId: string, keySecret: string): KeysResult {
  const id = checkKeyId(keyId);
  const secret = checkKeySecret(keySecret);
  const before = readEnvFile(file);
  const values: Record<string, string> = { RAZORPAY_KEY_ID: id, RAZORPAY_KEY_SECRET: secret };
  const generatedWebhookSecret = readValue(before, "RAZORPAY_WEBHOOK_SECRET") === null;
  if (generatedWebhookSecret) values.RAZORPAY_WEBHOOK_SECRET = randomBytes(32).toString("hex");
  writeEnvValues(file, values);
  return { generatedWebhookSecret };
}

/** The file's text, or "" when there is none. Refuses a symlink. */
function readEnvFile(file: string): string {
  if (existsSync(file) && lstatSync(file).isSymbolicLink()) {
    throw new KeyInputError("The env file is a symbolic link; refusing to write through it.");
  }
  return existsSync(file) ? readFileSync(file, "utf8") : "";
}

/**
 * Sets the given variables in `file` and keeps every other line. Writes a temporary file at mode
 * 600 and renames it over the old one, so a failure leaves the old file whole.
 */
export function writeEnvValues(file: string, values: Record<string, string>): void {
  const before = readEnvFile(file);
  const temp = `${file}.tmp-${process.pid}`;
  writeFileSync(temp, setValues(before, values), { mode: 0o600, flag: "wx" });
  try {
    chmodSync(temp, 0o600);
    renameSync(temp, file);
  } catch (error) {
    rmSync(temp, { force: true }); // it may hold secrets
    throw error;
  }
  chmodSync(file, 0o600);
}
