// Proves the Tailwind theme is replaced, not extended: default palette, radius, shadow and
// off-scale spacing classes must compile to nothing, while our token classes do compile.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { compile } from "tailwindcss";

const root = path.resolve(import.meta.dirname, "../..");
const twDir = path.join(root, "node_modules/tailwindcss");

async function buildFor(candidates: string[]): Promise<string> {
  const entry = path.join(root, "src/app/globals.css");
  const css = await readFile(entry, "utf8");
  const compiler = await compile(css, {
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
  return compiler.build(candidates);
}

function ruleFor(css: string, cls: string): boolean {
  const escaped = cls.replace(/[.\[\]#()/:]/g, (c) => `\\${c}`);
  return css.includes(`.${escaped}`);
}

describe("Tailwind theme", () => {
  const banned = [
    "bg-zinc-500",
    "text-gray-700",
    "bg-blue-600",
    "bg-white",
    "text-black",
    "rounded-xl",
    "rounded-2xl",
    "shadow-lg",
    "shadow-md",
    "p-7",
    "gap-9",
    "mt-11",
    "px-14",
    "text-5xl",
    "blur-md",
  ];

  it.each(banned)("generates no CSS for %s", async (cls) => {
    const css = await buildFor([cls]);
    expect(ruleFor(css, cls)).toBe(false);
  });

  const allowed = [
    "bg-paper",
    "text-ink-muted",
    "bg-accent",
    "rounded-sm",
    "rounded-lg",
    "shadow-1",
    "shadow-2",
    "p-4",
    "gap-6",
    "mt-32",
    "text-md",
    "text-4xl",
    "font-display",
    "max-w-flow",
    "w-rail",
  ];

  it.each(allowed)("generates CSS for token class %s", async (cls) => {
    const css = await buildFor([cls]);
    expect(ruleFor(css, cls)).toBe(true);
  });

  it("maps p-4 to the 16px token and rounded-lg to 8px", async () => {
    const css = await buildFor(["p-4", "rounded-lg"]);
    expect(css).toMatch(/\.p-4\s*{\s*padding:\s*var\(--space-4\)/);
    expect(css).toMatch(/\.rounded-lg\s*{\s*border-radius:\s*var\(--radius-lg\)/);
  });
});
