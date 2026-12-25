// Deterministic randomness and IDs for the seed (DEMO_DATA.md section 4: seeded PRNG, seed 2026).

import { createHash } from "node:crypto";

export const SEED = 2026;

export type Rng = {
  next: () => number;
  /** Integer in [min, max], both included. */
  int: (min: number, max: number) => number;
  chance: (p: number) => boolean;
  pick: <T>(items: readonly T[]) => T;
  weighted: <T>(items: readonly T[], weight: (item: T) => number) => T;
};

/** mulberry32: small, fast, and the same sequence on every machine. */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  return {
    next,
    int,
    chance: (p) => next() < p,
    pick: (items) => items[Math.floor(next() * items.length)]!,
    weighted: (items, weight) => {
      const total = items.reduce((sum, i) => sum + weight(i), 0);
      let r = next() * total;
      for (const item of items) {
        r -= weight(item);
        if (r < 0) return item;
      }
      return items[items.length - 1]!;
    },
  };
}

/** A 32-bit seed per stream: SEED mixed with the stream's name (FNV-1a). */
export function seedFor(stream: string): number {
  let h = 0x811c9dc5 ^ SEED;
  for (const ch of stream) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** True for an ID stableUuid made; a visitor's rows have random ones (version 4). */
export const isSeededId = (id: string) => id[14] === "8";

/** A stable UUID (version 8, "custom") from a name, so rows keep their IDs across reseeds. */
export function stableUuid(name: string): string {
  const b = createHash("sha256").update(`slatehour-seed/${name}`).digest();
  b[6] = (b[6]! & 0x0f) | 0x80;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = b.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
