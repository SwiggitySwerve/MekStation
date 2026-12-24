import { GamePhase, GameStatus, type IGameSession } from '@/types/gameplay';

/**
 * Why the unit may not spot the target now, in the player's words, or null.
 * With no target yet, only the unit itself is judged. Spotting leaves the
 * unit free to fire (MegaMek 48fcb2f64a1b, TWGameManager.java:10434-10437);
 * its own attacks then pay +1 (ComputeAttackerToHitMods.java:213-218).
 */
export function spotRefusal(
  session: IGameSession,
  unitId: string,
  targetId: string | null,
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
  if (unit.shutdown || !unit.pilotConscious) return 'This unit cannot spot.';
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
  return target.side === unit.side ? 'Cannot spot a friendly target.' : null;
}
