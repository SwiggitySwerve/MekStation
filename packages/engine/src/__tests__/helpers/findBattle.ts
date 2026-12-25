export interface IBattleSearch<T> {
  /** What the battle must contain, in words for the failure message. */
  readonly needs: string;
  /** A seed that fits today, so a search normally plays one battle. */
  readonly firstSeed: number;
  readonly seeds?: number;
  readonly play: (seed: number) => T | Promise<T>;
  readonly fits: (battle: T) => boolean;
}

/**
 * Plays the battles of consecutive seeds and returns the first that contains
 * what the test needs. A rule change moves the dice, so a test names the battle
 * it needs here instead of trusting one seed to keep producing it. A search
 * that played more than five battles prints the seed to start at.
 */
export async function findBattle<T>({
  needs,
  firstSeed,
  seeds = 100,
  play,
  fits,
}: IBattleSearch<T>): Promise<T> {
  for (let seed = firstSeed; seed < firstSeed + seeds; seed++) {
    const battle = await play(seed);
    if (fits(battle)) {
      // Straight to stderr, because CI runs Jest with --silent.
      if (seed - firstSeed >= 5)
        process.stderr.write(
          `Slow battle search: set firstSeed ${firstSeed} to ${seed} for "${needs}"\n`,
        );
      return battle;
    }
  }
  throw new Error(
    `No battle from seed ${firstSeed} to ${firstSeed + seeds - 1} has ${needs}`,
  );
}
