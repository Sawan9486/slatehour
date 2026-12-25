import { parseEnv, type Env } from "./lib/env-schema";

// Validated once at import, for app code. next.config.ts calls the same parseEnv from
// ./lib/env-schema at load time, so `next build` and `next dev` stop with a readable message
// when a variable is missing or unsafe.
export const env: Env = parseEnv(process.env);
