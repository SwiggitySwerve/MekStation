import type { GameSide, IGameState } from '@/types/gameplay';
import type { IFogContact } from '@/types/gameplay/FogView';

/**
 * What marks a battle state as one side's view, for a state built by hand. A
 * played battle gets it from `FogViewFold`.
 */
export function fogViewOf(
  contacts: Readonly<Record<string, Pick<IFogContact, 'seen' | 'lastKnown'>>>,
  activeSide: GameSide | null = null,
): NonNullable<IGameState['fogView']> {
  return {
    contacts: Object.fromEntries(
      Object.entries(contacts).map(([id, contact]) => [
        id,
        { detail: 'exact', turn: 1, ...contact } satisfies IFogContact,
      ]),
    ),
    activeSide,
    activeUnitId: null,
  };
}
