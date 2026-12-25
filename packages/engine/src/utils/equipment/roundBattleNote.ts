/**
 * Special rounds the battle has no rule for: they fire as the standard round of
 * the launcher. Take a kind out of this list when its rule is built.
 */
const PLAIN_ROUNDS: ReadonlySet<string> = new Set([
  'fragmentation',
  'swarm',
  'tandem-charge',
  'thunder',
]);

/** The same in a few words, for a catalog row. */
export const PLAIN_ROUND_LABEL = 'Fires as standard round';

/**
 * What the player is told about such a round, by its catalog variant
 * (`Tandem-Charge`) or the munition of its bin (`tandem-charge`).
 */
export function plainRoundNote(kind: string | undefined): string | undefined {
  return kind && PLAIN_ROUNDS.has(kind.toLowerCase())
    ? 'No effect in battle yet: it fires as the standard round.'
    : undefined;
}
