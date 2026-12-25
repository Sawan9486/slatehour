// Before the code is published: searches everything reachable from a git ref (every commit's
// message, author and committer, every file name and every version of every file) for words that
// must not be public, for email addresses that aren't made up, and for the shapes of common keys.
//
//   pnpm check:public [ref]          the ref defaults to HEAD
//
// The words are kept outside the repository: one regular expression per line, any case, # for a
// comment, in the file PUBLIC_WORDS names (default: public-words.txt in the home folder). A hit is
// reported as the line's number, never the word, so this output can be shown to anyone.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const ref = process.argv[2] ?? "HEAD";
const list = process.env.PUBLIC_WORDS ?? path.join(homedir(), "public-words.txt");
const rules = [];
try {
  readFileSync(list, "utf8")
    .split("\n")
    .forEach((line, i) => {
      const word = line.trim();
      if (word && !word.startsWith("#"))
        rules.push([`word on line ${i + 1} of the list`, new RegExp(word, "i")]);
    });
} catch (error) {
  console.error(
    error instanceof SyntaxError ? "A line isn't a valid expression." : "No word list.",
  );
  process.exit(2);
}
if (rules.length === 0) {
  console.error("The word list is empty.");
  process.exit(2);
}
rules.push(
  ["a live Razorpay key", /rzp_live_(?![a-z0-9]*(?:fake|0000|1234|abc|secret|should|never))[a-z0-9]{10,}/i], // prettier-ignore
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["a GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
  ["a Resend key", /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}/],
  ["a Vercel Blob token", /vercel_blob_rw_[A-Za-z0-9_]{10,}/],
  ["an AWS key", /\bAKIA[A-Z0-9]{16}\b/],
  ["a remote database password", /postgres(?:ql)?:\/\/[^\s:/@]+:[^\s@]{8,}@[\w.-]+\.neon\.tech/],
);

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/gi;
// Reserved for examples (RFC 2606), GitHub's private address, and the sender Resend gives everyone.
const FINE =
  /@(?:[\w-]+\.)*example\.(?:com|org|net)$|\.(?:invalid|test|example)$|@users\.noreply\.github\.com$|^onboarding@resend\.dev$/i;

const git = (args, input) => execFileSync("git", args, { input, maxBuffer: 1 << 30 });
const problems = new Set();
function look(where, text, binary = false) {
  for (const [name, re] of rules) if (re.test(text)) problems.add(`${where}: ${name}`);
  if (!binary && (text.match(EMAIL) ?? []).some((e) => !FINE.test(e)))
    problems.add(`${where}: an email address`);
}

const commits = git(["rev-list", ref]).toString().trim().split("\n");
for (const id of commits) look(`commit ${id.slice(0, 10)}`, git(["cat-file", "commit", id]).toString()); // prettier-ignore
const seen = new Set();
for (const id of commits) {
  for (const entry of git(["ls-tree", "-r", "-z", id]).toString().split("\0")) {
    const [meta, file] = entry.split("\t");
    if (!file || seen.has(entry)) continue;
    seen.add(entry);
    look(`name of ${file}`, file);
    const bytes = git(["cat-file", "blob", meta.split(" ")[2]]);
    // Pictures and fonts: only their readable stretches, or chance letters would match.
    const binary = bytes.includes(0);
    const text = bytes.toString(binary ? "latin1" : "utf8");
    const readable = binary ? (text.match(/[\x20-\x7e]{8,}/g) ?? []).join("\n") : text;
    look(`${file} in ${id.slice(0, 10)}`, readable, binary);
  }
}
console.log(`Looked for ${rules.length} patterns in ${commits.length} commits and ${seen.size} files.`); // prettier-ignore
if (problems.size > 0) {
  console.error([...problems].join("\n"));
  process.exit(1);
}
console.log("Nothing private found.");
