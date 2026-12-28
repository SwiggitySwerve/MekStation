/** The side named by a `player-` or `opponent-` runner unit id, or null. */
export function sideFromUnitId(unitId: string): 'player' | 'opponent' | null {
  if (unitId.startsWith('player-')) return 'player';
  if (unitId.startsWith('opponent-')) return 'opponent';
  return null;
}
