// @vitest-environment node
// scripts/check-public.mjs in a throwaway repository: it passes a clean one, and fails on a
// planted word in a file, in an old version of a file and in a commit message, without printing it.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const script = path.resolve("scripts/check-public.mjs");
let dir: string;
const git = (...args: string[]) =>
  execFileSync("git", ["-c", "commit.gpgsign=false", ...args], {
    cwd: dir,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Dana",
      GIT_AUTHOR_EMAIL: "dana@example.com",
      GIT_COMMITTER_NAME: "Dana",
      GIT_COMMITTER_EMAIL: "dana@example.com",
    },
  });
const commit = (file: string, text: string, message: string) => {
  writeFileSync(path.join(dir, file), text);
  git("add", "code.txt");
  git("commit", "-qm", message);
};
const check = (words = "words.txt") => {
  const r = spawnSync("node", [script], {
    cwd: dir,
    env: { ...process.env, PUBLIC_WORDS: path.join(dir, words) },
    encoding: "utf8",
  });
  return { status: r.status, out: r.stdout + r.stderr };
};

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "check-public-"));
  git("init", "-q");
  writeFileSync(path.join(dir, "words.txt"), "# a comment\nzebra\n");
  commit("code.txt", "horses, dana@example.com", "Add horses");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it("passes a clean repository, and refuses to run without its list", () => {
  expect(check().status).toBe(0);
  expect(check("missing.txt").status).toBe(2);
});

it.each([
  ["a file", () => commit("code.txt", "a Zebra", "Change")],
  ["an old version", () => (commit("code.txt", "a zebra", "One"), commit("code.txt", "x", "Two"))],
  ["a message", () => commit("code.txt", "x", "Remove the zebra")],
])("fails on a planted word in %s, and doesn't repeat it", (_where, plant) => {
  plant();
  const { status, out } = check();
  expect(status).toBe(1);
  expect(out).toContain("word on line 2");
  expect(out).not.toMatch(/zebra/i);
});

it("fails on an address that isn't made up, and on a key's shape", () => {
  commit("code.txt", ["someone", "mail.com"].join("@"), "One");
  expect(check().out).toContain("an email address");
  commit("code.txt", `ghp_${"a1".repeat(18)}`, "Two");
  expect(check().out).toContain("a GitHub token");
});
