#!/usr/bin/env node
// Fails when a colour literal appears in src/ outside src/styles/tokens.css.
// Catches hex values, rgb()/hsl()/oklch()-style functions, CSS named black/white,
// and Tailwind arbitrary values on colour utilities (bg-[...], text-[...]) unless they use var(--token).
// Runs as part of `pnpm lint`.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const srcDir = path.join(root, "src");

// Files allowed to hold literals, each with the reason. Keep this list short.
const EXCEPTIONS = new Map([
  ["src/styles/tokens.css", "the token definitions themselves"],
  [
    "src/lib/contrast.test.ts",
    "WCAG reference colours (black, white, #777) and the token values the parser must return",
  ],
  [
    "src/lib/tenant-colors.test.ts",
    "reference values for the color-mix mirror and malformed accents the validator must reject",
  ],
  [
    "src/lib/email/palette.generated.ts",
    "email clients can't read CSS variables: generated from tokens.css, palette.test.ts keeps them equal",
  ],
  [
    "src/lib/seed/data.ts",
    "each demo tenant's accent_hex: seed data written to the database, validated on read, not a style",
  ],
]);

const EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".css", ".svg", ".json", ".md"]);

const CHECKS = [
  {
    name: "hex colour",
    re: /(?<![\w&/])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g,
  },
  { name: "colour function", re: /\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color)\(/g },
  {
    name: "Tailwind arbitrary colour",
    re: /\b(?:bg|text|border(?:-[trblxy])?|fill|stroke|outline|ring|ring-offset|decoration|divide|placeholder|caret|accent|shadow|from|via|to)-\[(?!var\(--)[^\]]*\]/g,
  },
  { name: "named colour", re: /:\s*(?:white|black)\s*[;!}]/g, only: ".css" },
];

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

const problems = [];
for await (const file of walk(srcDir)) {
  const rel = path.relative(root, file).split(path.sep).join("/");
  const ext = path.extname(file);
  if (!EXTENSIONS.has(ext) || EXCEPTIONS.has(rel)) continue;
  const lines = (await readFile(file, "utf8")).split("\n");
  lines.forEach((line, i) => {
    for (const check of CHECKS) {
      if (check.only && check.only !== ext) continue;
      for (const m of line.matchAll(check.re)) {
        problems.push(`${rel}:${i + 1}:${m.index + 1}  ${check.name} "${m[0]}"`);
      }
    }
  });
}

if (problems.length > 0) {
  console.error("Colour literals found outside src/styles/tokens.css. Use a token instead:\n");
  for (const p of problems) console.error(`  ${p}`);
  console.error(`\n${problems.length} problem(s).`);
  process.exit(1);
}
console.log("check-colours: no colour literals outside tokens.css.");
