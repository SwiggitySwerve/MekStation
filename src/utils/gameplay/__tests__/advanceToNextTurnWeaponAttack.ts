/** @spec openspec/specs/game-session-management/spec.md */
import { GameSide, type IGameSession } from '@/types/gameplay';

import { advancePhase, rollInitiative } from '../gameSession';

export function advanceToNextTurnWeaponAttack(
  session: IGameSession,
): IGameSession {
  let next = advancePhase(session); // PhysicalAttack
  next = advancePhase(next); // Heat
  next = advancePhase(next); // End
  next = advancePhase(next); // Next turn Initiative
  next = rollInitiative(next, GameSide.Player, () => 3);
  next = advancePhase(next); // Movement
  next = advancePhase(next); // WeaponAttack
  return next;
}
