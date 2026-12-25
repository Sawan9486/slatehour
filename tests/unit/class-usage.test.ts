// Every Tailwind utility written in src/ must produce CSS. With the theme replaced, an off-scale
// class (p-7, h-96) or a typo compiles to nothing without any warning; this test catches it.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { compile } from "tailwindcss";

const root = path.resolve(import.meta.dirname, "../..");
const twDir = path.join(root, "node_modules/tailwindcss");

// Utility roots worth checking: anything spacing-, size-, color- or type-scale driven.
const ROOTS = [
  "p",
  "px",
  "py",
  "pt",
  "pr",
  "pb",
  "pl",
  "m",
  "mx",
  "my",
  "mt",
  "mr",
  "mb",
  "ml",
  "gap",
  "gap-x",
  "gap-y",
  "space-x",
  "space-y",
  "w",
  "h",
  "min-w",
  "min-h",
  "max-w",
  "max-h",
  "size",
  "top",
  "right",
  "bottom",
  "left",
  "inset",
  "inset-x",
  "inset-y",
  "translate-x",
  "translate-y",
  "bg",
  "text",
  "border",
  "border-t",
  "border-r",
  "border-b",
  "border-l",
  "border-x",
  "border-y",
  "rounded",
  "rounded-l",
  "rounded-r",
  "rounded-t",
  "rounded-b",
  "shadow",
  "font",
  "leading",
  "tracking",
  "outline",
  "decoration",
  "fill",
  "stroke",
  "grid-cols",
  "col-span",
  "z",
  "opacity",
  "duration",
  "ease",
  "underline-offset",
  "basis",
  "rotate",
  "-rotate",
  "-translate-x",
  "-translate-y",
  "-top",
  "-mt",
  "-mx",
  "-m",
  "line-clamp",
];

async function* walk(dir: string): AsyncGenerator<string> {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    // Emails are styled inline (email clients don't load the app's CSS): no utility classes.
    if (e.isDirectory() && full === path.join(root, "src/lib/email")) continue;
    // SVG attribute names ("stroke-width"), read from and written to uploaded files: no classes.
    if (full === path.join(root, "src/lib/uploads/svg.ts")) continue;
    if (e.isDirectory()) yield* walk(full);
    else if (/\.(tsx?|mts)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) yield full;
  }
}

function utilityPart(token: string): string {
  // Strip variants ("md:", "data-[x=y]:", "[&>*]:") and the important marker.
  let depth = 0;
  let last = 0;
  for (let i = 0; i < token.length; i++) {
    const c = token[i];
    if (c === "[") depth++;
    else if (c === "]") depth--;
    else if (c === ":" && depth === 0) last = i + 1;
  }
  return token.slice(last).replace(/^!|!$/g, "");
}

function looksLikeUtility(u: string): boolean {
  return ROOTS.some((r) => u.startsWith(`${r}-`));
}

async function collect(): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for await (const file of walk(path.join(root, "src"))) {
    const src = await readFile(file, "utf8");
    for (const m of src.matchAll(/"([^"\n]*)"|`([^`$]*)`/g)) {
      const literal = m[1] ?? m[2] ?? "";
      // Sentences and labels have capitals; class strings never do outside [arbitrary] values.
      if (/[A-Z]/.test(literal.replace(/\[[^\]]*\]/g, ""))) continue;
      for (const token of literal.split(/\s+/)) {
        if (!/^[!a-z\[&-][\w\-:\[\]=/.()&>*%,_#!@~]*$/.test(token)) continue;
        if (!looksLikeUtility(utilityPart(token))) continue;
        if (!found.has(token)) found.set(token, path.relative(root, file));
      }
    }
  }
  return found;
}

async function compiler() {
  const entry = path.join(root, "src/app/globals.css");
  return compile(await readFile(entry, "utf8"), {
    base: path.dirname(entry),
    loadStylesheet: async (id: string, base: string) => {
      const file =
        id === "tailwindcss"
          ? path.join(twDir, "index.css")
          : id.startsWith("tailwindcss/")
            ? path.join(twDir, id.slice("tailwindcss/".length))
            : path.resolve(base, id);
      return { path: file, base: path.dirname(file), content: await readFile(file, "utf8") };
    },
  });
}

describe("class usage", () => {
  it("every utility class in src/ generates CSS", async () => {
    const classes = await collect();
    expect(classes.size).toBeGreaterThan(50);
    const tw = await compiler();
    let previous = tw.build([]);
    const dead: string[] = [];
    for (const [cls, file] of classes) {
      const next = tw.build([cls]);
      if (next === previous) dead.push(`${cls}  (${file})`);
      previous = next;
    }
    expect(dead, `Classes that generate no CSS:\n${dead.join("\n")}`).toEqual([]);
  });
});
