import { readFileSync } from "node:fs";
import path from "node:path";
import { parseColorTokens, type TokenMap } from "@/lib/tokens";

// Server components only (reads the file system). Reads tokens.css at build time so /styleguide shows the real values and computed ratios.
const css = readFileSync(path.join(process.cwd(), "src/styles/tokens.css"), "utf8");

export const baseTokens: TokenMap = parseColorTokens(css);
export const tenantTokens: Record<"juniper-row" | "stonecrop", TokenMap> = {
  "juniper-row": parseColorTokens(css, ".tenant-juniper-row"),
  stonecrop: parseColorTokens(css, ".tenant-stonecrop"),
};
