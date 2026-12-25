import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";
import jsxA11y from "eslint-plugin-jsx-a11y";
import path from "node:path";

// Local rules for the database boundary (docs/ARCHITECTURE.md section 4).
const DB_DIR = path.resolve(import.meta.dirname, "src/lib/db");
// What the rest of the app may import from src/lib/db: the guarded entry point, the schema
// (column types), the allowed-value lists, and connection-target (resolves a URL the way pg will,
// without connecting; the seed's localhost guard needs it).
const DB_PUBLIC = new Set(["index", "schema", "values", "connection-target"]);
const RAW_PACKAGES =
  /^(pg|pg-[\w-]+|@neondatabase\/[\w-]+|drizzle-orm\/(node-postgres|neon[\w-]*|postgres-js))(\/.*)?$/;

function rawDbModule(source, filename) {
  if (RAW_PACKAGES.test(source)) return true;
  let target = null;
  if (source.startsWith("@/lib/db")) target = path.join(DB_DIR, "..", "..", source.slice(2));
  else if (source.startsWith(".")) target = path.resolve(path.dirname(filename), source);
  if (!target) return false;
  const rel = path.relative(DB_DIR, target.replace(/\.(ts|tsx|js|mjs)$/, ""));
  if (rel.startsWith("..") || path.isAbsolute(rel)) return false;
  return !DB_PUBLIC.has(rel === "" ? "index" : rel);
}

function sourceOf(node) {
  if (node.type === "CallExpression") {
    const arg = node.arguments[0];
    const isRequire = node.callee.type === "Identifier" && node.callee.name === "require";
    return isRequire && arg?.type === "Literal" && typeof arg.value === "string" ? arg.value : null;
  }
  return node.source?.type === "Literal" && typeof node.source.value === "string"
    ? node.source.value
    : null;
}

const slatehour = {
  rules: {
    "no-raw-db": {
      meta: {
        type: "problem",
        messages: {
          raw: "The raw database client stays in src/lib/db. Use withTenant or a lookup helper from @/lib/db.",
        },
      },
      create(context) {
        const check = (node) => {
          const source = sourceOf(node);
          if (source && rawDbModule(source, context.filename)) {
            context.report({ node, messageId: "raw" });
          }
        };
        return {
          ImportDeclaration: check,
          ImportExpression: check,
          ExportAllDeclaration: check,
          ExportNamedDeclaration: check,
          CallExpression: check,
        };
      },
    },
    "no-auth-pool": {
      meta: {
        type: "problem",
        messages: {
          pool: "authPool is the raw app pool for Better Auth's global tables: src/lib/auth only.",
        },
      },
      create(context) {
        return {
          Identifier(node) {
            if (node.name === "authPool") context.report({ node, messageId: "pool" });
          },
        };
      },
    },
    "no-tenant-setting": {
      meta: {
        type: "problem",
        messages: {
          setting:
            "app.tenant_id and set_config belong to withTenant in src/lib/db only. A setting made elsewhere could outlive its transaction on a pooled connection.",
        },
      },
      create(context) {
        const bad = (text) =>
          typeof text === "string" && (text.includes("app.tenant_id") || /set_config/i.test(text));
        const report = (node) => context.report({ node, messageId: "setting" });
        return {
          Literal(node) {
            if (bad(node.value)) report(node);
          },
          TemplateElement(node) {
            if (bad(node.value.cooked ?? node.value.raw)) report(node);
          },
        };
      },
    },
    "no-admin-url": {
      meta: {
        type: "problem",
        messages: {
          admin: "DATABASE_ADMIN_URL is for migrations and the seed only, never the app.",
        },
      },
      create(context) {
        const report = (node) => context.report({ node, messageId: "admin" });
        return {
          Identifier(node) {
            if (node.name === "DATABASE_ADMIN_URL") report(node);
          },
          Literal(node) {
            if (node.value === "DATABASE_ADMIN_URL") report(node);
          },
          TemplateElement(node) {
            if (node.value.cooked?.includes("DATABASE_ADMIN_URL")) report(node);
          },
        };
      },
    },
  },
};

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  {
    // Next's preset enables only a few jsx-a11y rules; turn on the plugin's full recommended set.
    // The plugin itself is already registered by eslint-config-next (for these file types only).
    files: ["**/*.{js,jsx,mjs,ts,tsx,mts,cts}"],
    rules: jsxA11y.flatConfigs.recommended.rules,
  },
  {
    // A CommonJS preload (node --require) has to use require().
    files: ["**/*.cjs"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
  {
    // Icons go through src/components/ui/icon.tsx so every one has stroke 1.5.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/components/ui/icons.ts", "src/components/ui/icon.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "lucide-react",
              message: "Import icons from @/components/ui/icons and render them with <Icon>.",
            },
          ],
        },
      ],
    },
  },
  {
    // Demo fixtures are for /styleguide and tests only: no component or page may show them.
    // typescript-eslint's copy of the rule, so it doesn't replace the lucide rule above.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/app/styleguide/**", "src/lib/demo/**", "src/**/*.test.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/lib/demo", "@/lib/demo/*", "**/lib/demo", "**/lib/demo/*"],
              message:
                "Demo fixtures are for /styleguide and tests only. Move shared helpers to src/lib.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { slatehour },
  },
  {
    // Raw pg, Drizzle drivers and src/lib/db internals: only src/lib/db (and
    // src/lib/auth). tests/unit/lint-boundaries.test.ts lints planted files to prove it.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/db/**", "src/lib/auth/**"],
    rules: { "slatehour/no-raw-db": "error" },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/db/**", "src/lib/auth/**"],
    rules: { "slatehour/no-auth-pool": "error" },
  },
  {
    // The tenant setting: only withTenant (src/lib/db) sets or reads it.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/db/**"],
    rules: { "slatehour/no-tenant-setting": "error" },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/env-schema.ts", "src/lib/env-schema.test.ts"],
    rules: { "slatehour/no-admin-url": "error" },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "tmp/**",
    "playwright-report/**",
    "test-results/**",
  ]),
]);
