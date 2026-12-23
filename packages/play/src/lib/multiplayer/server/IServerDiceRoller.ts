import type { D6Roller } from '@/utils/gameplay/diceTypes';

/**
 * Server-side dice roller contract. Every entry point produces a uniform
 * d6 in [1, 6]. Implementations: `CryptoDiceRoller` (production) and
 * `SeededDiceRoller` (debug `?seed=N` path).
 */
export interface IServerDiceRoller {
  /** Roll a single d6 in [1, 6]. */
  d6(): number;
  /**
   * Expose a `D6Roller` callback for engine resolvers. The callback is
   * stable across calls (same identity) so callers can treat it as a
   * cached function reference.
   */
  asD6Roller(): D6Roller;
}
