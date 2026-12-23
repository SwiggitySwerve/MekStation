/**
 * Mulberry32 PRNG implementation for deterministic random number generation
 * @see https://github.com/bryc/code/blob/master/jshash/PRNGs.md#mulberry32
 * @spec openspec/specs/simulation-system/spec.md
 */
// Mulberry32 adds this constant on every draw. The state keeps the unwrapped
// sum, so an exact (safe-integer) state names exactly one draw count.
const STEP = 0x6d2b79f5;

export class SeededRandom {
  private state: number;
  private readonly initialSeed: number;

  constructor(seed: number) {
    this.initialSeed = seed >>> 0;
    this.state = this.initialSeed;
  }

  next(): number {
    let t = (this.state += STEP);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  nextInt(max: number): number {
    return Math.floor(this.next() * max);
  }

  nextRange(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /** Runtime transaction state; not a stored replay identity. */
  snapshot(): number {
    return this.state;
  }

  restore(state: number): void {
    this.state = state;
  }

  /** Draws taken since the initial seed. Refuses an inexact or foreign state. */
  drawCount(): number {
    const draws = (this.state - this.initialSeed) / STEP;
    if (
      !Number.isSafeInteger(this.state) ||
      !Number.isSafeInteger(draws) ||
      draws < 0
    )
      throw new RangeError('Random state is not a draw position of its seed');
    return draws;
  }

  /** The stream `draws` draws after `seed`; refuses an inexact position. */
  static atDrawCount(seed: number, draws: number): SeededRandom {
    const random = new SeededRandom(seed);
    const state = random.initialSeed + draws * STEP;
    if (
      !Number.isSafeInteger(draws) ||
      draws < 0 ||
      !Number.isSafeInteger(state)
    )
      throw new RangeError('Draw count is not an exact position of the seed');
    random.state = state;
    return random;
  }

  /**
   * Reset the PRNG to its initial seed state
   */
  reset(): void {
    this.state = this.initialSeed;
  }
}
