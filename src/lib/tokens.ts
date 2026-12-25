// Reads color tokens out of tokens.css text so contrast is computed from the real values,
// not copied from DESIGN.md. Pure: callers pass the CSS text in.

export type TokenMap = Record<string, string>;

/** Hex color custom properties declared in the first :root block, keyed without the leading --. */
export function parseColorTokens(css: string, selector = ":root"): TokenMap {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const block = new RegExp(`${escaped}\\s*{([^}]*)}`).exec(css)?.[1] ?? "";
  const out: TokenMap = {};
  for (const m of block.matchAll(/--([\w-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    out[m[1]!] = m[2]!.toLowerCase();
  }
  return out;
}
