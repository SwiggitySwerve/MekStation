/**
 * Special rounds the battle has no rule for: they fire as the standard round of
 * the launcher. Take a kind out of this list when its rule is built.
 */
const PLAIN_ROUNDS: ReadonlySet<string> = new Set(['swarm', 'thunder']);

/** The same rounds sold loose, which no launcher draws in a battle. */
const UNFIRED_ROUNDS: ReadonlySet<string> = new Set([
  'lrm-swarm-ammo',
  'lrm-thunder-ammo',
]);

/** What the player is told of a bin of such rounds, by its munition. */
export function plainRoundNote(kind: string | undefined): string | undefined {
  return kind && PLAIN_ROUNDS.has(kind.toLowerCase())
    ? 'No effect in battle yet: it fires as the standard round.'
    : undefined;
}

/** What the catalog says of such a round: in a few words, and in full. */
export function catalogRoundNote(
  round: { readonly id: string; readonly variant?: string } | null | undefined,
): { readonly label: string; readonly text: string } | undefined {
  if (round && UNFIRED_ROUNDS.has(round.id))
    return {
      label: 'Not fired in battle yet',
      text: 'No effect in battle yet: no launcher fires it.',
    };
  const text = plainRoundNote(round?.variant);
  return text ? { label: 'Fires as standard round', text } : undefined;
}
