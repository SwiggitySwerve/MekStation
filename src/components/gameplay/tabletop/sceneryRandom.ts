/**
 * Coordinate-seeded random stream for decorative tabletop scenery. Visual
 * only: no game rule, simulation or replay ever reads these values.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

export interface ISceneryRandom {
  /** Uniform value in [0, 1). */
  readonly next: () => number;
  /** Uniform value in [min, max). */
  readonly range: (min: number, max: number) => number;
  /** Integer in [min, max] inclusive. */
  readonly int: (min: number, max: number) => number;
  /** One element of a non-empty list. */
  readonly pick: <T>(items: readonly T[]) => T;
}

export function createSceneryRandom(
  q: number,
  r: number,
  salt: number,
): ISceneryRandom {
  // Mix each input through an avalanche step in turn. A plain XOR of the
  // products gives mirrored coordinates (q, r) and (-q, -r) the same seed.
  const mix = (h: number, value: number) => {
    let k = Math.imul(value | 0, 0xcc9e2d51);
    k = Math.imul((k << 15) | (k >>> 17), 0x1b873593);
    h ^= k;
    h = Math.imul((h << 13) | (h >>> 19), 5) + 0xe6546b64;
    return h | 0;
  };
  let state = mix(mix(mix(0x9747b28c, q), r), salt);
  state = Math.imul(state ^ (state >>> 16), 0x85ebca6b);
  state = Math.imul(state ^ (state >>> 13), 0xc2b2ae35);
  state = (state ^ (state >>> 16)) >>> 0;
  const next = (): number => {
    // mulberry32
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const range = (min: number, max: number) => min + (max - min) * next();
  const int = (min: number, max: number) =>
    min + Math.floor(next() * (max - min + 1));
  const pick = <T>(items: readonly T[]): T =>
    items[Math.floor(next() * items.length)];
  return { next, range, int, pick };
}
