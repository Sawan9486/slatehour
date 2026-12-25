// Lets Node run the TypeScript scripts (seed, migrate) directly: Node strips the types itself.
// This resolves what the bundler would: the @/ alias and extensionless imports inside src/.
//   node --import ./scripts/ts-hooks.mjs scripts/seed.ts
import { statSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const src = path.resolve(import.meta.dirname, "..", "src");
const candidates = (base) => [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")];

registerHooks({
  resolve(specifier, context, nextResolve) {
    let base = null;
    if (specifier.startsWith("@/")) {
      base = path.join(src, specifier.slice(2));
    } else if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith("file:") &&
      // Packages resolve themselves: rewriting their relative requires hides CommonJS
      // re-exports (react/jsx-runtime's Fragment) from Node's ESM import.
      !context.parentURL.includes("/node_modules/")
    ) {
      base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
    }
    if (base) {
      const file = candidates(base).find((f) => statSync(f, { throwIfNoEntry: false })?.isFile());
      if (file) return nextResolve(pathToFileURL(file).href, context);
    }
    return nextResolve(specifier, context);
  },
});
