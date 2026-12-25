/**
 * The first declaration fixes the primary target for this attacker's turn. When choosing the
 * order for an autonomous volley, prefer the first forward target, per
 * MegaMek 48fcb2f64 Compute.java:2648-2655,2674-2699,2721-2785.
 */
import type {
  IGameSession,
  IGameState,
  IHexCoordinate,
  ISecondaryTarget,
} from '@/types/gameplay';

import { isStrafing } from './aerospace/strafing';
import { declaredAttacksForTurn, landsLater } from './attackLegality';
import { isTagDesignatorWeapon } from './designatorMarkers';
import {
  attackerArcContextFromUnitState,
  attackerTorsoArcTo,
  isTargetInAttackerTorsoFrontArc,
  type IAttackerArcContext,
} from './weaponMountFiringArc';

export function primaryTargetThisTurn(
  session: IGameSession,
  attackerId: string,
): string | undefined {
  for (const attack of declaredAttacksForTurn(session, attackerId))
    return attack.targetId;
  return undefined;
}

/**
 * The primary target of this turn's weapon fire. TAG fires in a phase of its own
 * (gameSessionAttackResolution.designators.ts), so a TAG shot fixes none.
 */
export function primaryFireTargetThisTurn(
  session: Pick<IGameSession, 'events' | 'currentState'>,
  attackerId: string,
): string | undefined {
  for (const fire of declaredAttacksForTurn(session, attackerId)) {
    const { targetId, weaponAttacks } = fire;
    const tagOnly =
      !!weaponAttacks?.length &&
      weaponAttacks.every(({ weaponId, weaponName }) =>
        isTagDesignatorWeapon({ id: weaponId, name: weaponName }),
      );
    if (!tagOnly && !landsLater(fire)) return targetId;
  }
  return undefined;
}

export function secondaryTargetForPosition(
  attacker: IAttackerArcContext,
  targetPosition: IHexCoordinate,
  targetId: string,
  primaryTargetId: string | null | undefined,
): ISecondaryTarget | undefined {
  if (!primaryTargetId || targetId === primaryTargetId) return undefined;
  const arc = attackerTorsoArcTo(attacker, targetPosition);
  return {
    isSecondary: true,
    inFrontArc: arc === 'front',
    ...(arc === 'rear' && { inRearArc: true }),
  };
}

export function selectPrimaryWeaponAttackTargetId(
  state: IGameState,
  attackerId: string,
  targetIds: readonly string[],
): string | undefined {
  const unit = state.units[attackerId];
  if (!unit) return targetIds[0];
  const attacker = attackerArcContextFromUnitState(attackerId, unit);
  return (
    targetIds.find((id) => {
      const target = state.units[id];
      return (
        target && isTargetInAttackerTorsoFrontArc(attacker, target.position)
      );
    }) ?? targetIds[0]
  );
}

export function buildSecondaryTargetState(
  state: IGameState,
  attackerId: string,
  targetId: string,
  primaryTargetId: string | undefined,
): ISecondaryTarget | undefined {
  const unit = state.units[attackerId],
    target = state.units[targetId];
  // A strafing run has no secondary targets
  // (ComputeAeroAttackerToHitMods.java:120-121).
  if (!unit || !target || isStrafing(unit)) return undefined;
  return secondaryTargetForPosition(
    attackerArcContextFromUnitState(attackerId, unit),
    target.position,
    targetId,
    primaryTargetId,
  );
}
