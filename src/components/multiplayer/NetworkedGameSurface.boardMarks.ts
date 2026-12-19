/**
 * Board-only selection marks for the hosted surface.
 *
 * @spec openspec/specs/multiplayer-game-surface/spec.md
 */
import type { IUnitToken } from '@/types/gameplay';

import { GamePhase } from '@/types/gameplay/GameSessionInterfaces';

/**
 * Board-only selection marks. The selected friendly unit and, during an
 * attack phase, the scoped weapon target get the same rings the solo board
 * draws. The planner and action bar keep the unmarked tokens.
 */
export function markBoardSelection(
  tokens: readonly IUnitToken[],
  selectedUnitId: string | null,
  targetUnitId: string | null,
  phase: GamePhase | undefined,
): readonly IUnitToken[] {
  const attacking =
    phase === GamePhase.WeaponAttack || phase === GamePhase.PhysicalAttack;
  const target = attacking ? targetUnitId : null;
  if (selectedUnitId === null && target === null) return tokens;
  return tokens.map((token) => {
    const isSelected = token.unitId === selectedUnitId;
    const isActiveTarget = token.unitId === target;
    return isSelected === token.isSelected &&
      isActiveTarget === Boolean(token.isActiveTarget)
      ? token
      : { ...token, isSelected, isActiveTarget };
  });
}
