import {
  GamePhase,
  GameStatus,
  type IGameSession,
  type IHexGrid,
} from '@/types/gameplay';

import { INFANTRY_PROTECTED } from './attackRefusal';
import { sessionAttackLineOfSight } from './combatProjection.los';
import { isRepresentedSpotterOperational } from './indirectFireSpotters';
import { effectiveSessionGrid } from './sessionTerrain';
import { isWithinSensorRange } from './visibility';

/**
 * Why the unit may not spot the target now, in the player's words, or null.
 * With no target yet, only the unit itself is judged. The spotter must see the
 * target (FiringDisplay.java:1871-1888), in fog also within its own sensor
 * range; without `grid` the board is the one the battle recorded, and an older
 * battle that recorded none is not judged by sight. Spotting leaves the
 * unit free to fire (MegaMek 48fcb2f64a1b, TWGameManager.java:10434-10437);
 * its own attacks then pay +1 (ComputeAttackerToHitMods.java:213-218).
 */
export function spotRefusal(
  session: IGameSession,
  unitId: string,
  targetId: string | null,
  grid?: IHexGrid | null,
): string | null {
  const { status, phase, units } = session.currentState;
  if (status !== GameStatus.Active) return 'The battle is not running.';
  if (phase !== GamePhase.WeaponAttack) {
    return 'Units spot in the weapon attack phase.';
  }
  const unit = units[unitId];
  if (!unit || unit.destroyed || unit.hasRetreated || unit.hasEjected) {
    return 'This unit is out of the battle.';
  }
  // The same facts an indirect attack asks of its spotter: among them, a unit
  // that got off its host this turn is inactive (Entity.java:2297, :11288).
  if (!isRepresentedSpotterOperational(unit)) return 'This unit cannot spot.';
  if (unit.sprintedThisTurn || unit.isEvading) {
    return 'This unit cannot spot after sprinting or evading.';
  }
  if (unit.madeMovementAttackThisTurn) {
    return 'This unit cannot spot while charging.';
  }
  if (unit.isSpotting) return 'This unit is already spotting.';
  if (targetId === null) return null;

  const target = units[targetId];
  if (!target || target.destroyed || target.hasRetreated || target.hasEjected) {
    return 'That target is out of the battle.';
  }
  if (target.side === unit.side) return 'Cannot spot a friendly target.';
  if (
    session.config.fogOfWar &&
    !isWithinSensorRange(unit, target, session.currentState)
  ) {
    return 'That target is beyond this unit’s sensors.';
  }
  const board = effectiveSessionGrid(session, grid ?? undefined);
  if (!board) return null;
  const line = sessionAttackLineOfSight(
    session,
    board,
    unitId,
    targetId,
    target.position,
  );
  if (line.infantryProtected) return `${INFANTRY_PROTECTED}.`;
  return line.hasLOS ? null : 'No line of sight to that target.';
}
