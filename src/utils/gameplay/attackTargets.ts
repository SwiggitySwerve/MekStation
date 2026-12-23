/**
 * The first declaration fixes the primary target for this attacker's turn
 * (openspec/specs/secondary-target-tracking/spec.md). When choosing the
 * order for an autonomous volley, prefer the first forward target, per
 * MegaMek 48fcb2f64 Compute.java:2648-2655,2674-2699,2721-2785.
 */
import type {
  IGameSession,
  IGameState,
  IHexCoordinate,
  ISecondaryTarget,
} from '@/types/gameplay';

import { declaredAttacksForTurn } from './attackLegality';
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
  if (!unit || !target) return undefined;
  return secondaryTargetForPosition(
    attackerArcContextFromUnitState(attackerId, unit),
    target.position,
    targetId,
    primaryTargetId,
  );
}
