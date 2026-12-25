import type { IGameSession } from '@/types/gameplay';

/**
 * Whether the computer plays this unit although it fights on a player's side.
 * The player gives such a unit no orders and does not wait for it.
 */
export const isComputerPlayed = (
  { units }: Pick<IGameSession, 'units'>,
  unitId: string,
): boolean =>
  units.some(({ id, playedBy }) => id === unitId && playedBy === 'computer');
