import type { IEncounter } from '@/types/encounter';

/**
 * A force's name as a person reads it beside its encounter. A campaign stores
 * "<company> <mission> Lance" and "<mission> OpFor"; the encounter's own name
 * already says the mission, so it is left out. The stored names stay.
 */
export function encounterForceName(
  encounter: Pick<
    IEncounter,
    'name' | 'playerForce' | 'opponentForce' | 'opForConfig'
  >,
  side: 'player' | 'opponent',
): string | undefined {
  const stored = encounter[`${side}Force`]?.forceName;
  // A contract's battle is named "<mission>: <kind of battle>".
  const missions = [encounter.name, encounter.name.replace(/: [^:]*$/, '')];
  for (const mission of missions) {
    if (side === 'opponent' && stored === `${mission} OpFor`)
      return encounter.opForConfig?.faction || 'OpFor';
    const end = ` ${mission} Lance`;
    if (side === 'player' && stored?.endsWith(end))
      return stored.slice(0, -end.length) || stored;
  }
  return stored;
}
