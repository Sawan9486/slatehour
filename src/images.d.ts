// Next writes the same line into next-env.d.ts, but only when it first runs, and that file isn't
// in git. Without this, `pnpm typecheck` fails in a fresh copy and in CI.
/// <reference types="next/image-types/global" />
