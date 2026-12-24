// Pure 32-bit PRNG. State is explicit, including when restored from a replay.
export interface RandomStep { readonly value: number; readonly state: number }
export function nextRandom(previous: number): RandomStep {
  const state = (previous + 0x6d2b79f5) >>> 0;
  let n = Math.imul(state ^ (state >>> 15), state | 1);
  n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
  return { state, value: ((n ^ (n >>> 14)) >>> 0) / 4294967296 };
}
