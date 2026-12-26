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
import { primaryTargetLimit } from './crewSeats';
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
 * The targets of this turn's weapon fire so far, the primary one first. TAG fires in a phase of its own
 * (gameSessionAttackResolution.designators.ts), so a TAG shot fixes none.
 * `volleyTargetIds` are all targets of the volley being declared.
 */
export function fireTargetsThisTurn(
  session: Pick<IGameSession, 'events' | 'currentState'>,
  attackerId: string,
  volleyTargetIds: readonly string[] = [],
): readonly string[] {
  const targets = new Set<string>();
  for (const fire of declaredAttacksForTurn(session, attackerId)) {
    const { targetId, weaponAttacks } = fire;
    const tagOnly =
      !!weaponAttacks?.length &&
      weaponAttacks.every(({ weaponId, weaponName }) =>
        isTagDesignatorWeapon({ id: weaponId, name: weaponName }),
      );
    if (!tagOnly && !landsLater(fire)) targets.add(targetId);
  }
  return [...new Set([...targets, ...volleyTargetIds])];
}

/**
 * Whether firing at this target counts as secondary: it is not the first, and
 * the targets are more than the crew may fire at freely. `fired` holds this
 * turn's targets in order (Compute.java:2700-2732).
 */
export function isSecondaryTarget(
  targetId: string,
  fired: readonly string[] | undefined,
  primaryTargets = 1,
): boolean {
  if (!fired?.length) return false;
  const targets = [...new Set([...fired, targetId])];
  return targets.length > primaryTargets && targets.indexOf(targetId) > 0;
}

export function secondaryTargetForPosition(
  attacker: IAttackerArcContext,
  targetPosition: IHexCoordinate,
  targetId: string,
  firedTargetIds: readonly string[] | undefined,
  primaryTargets?: number,
): ISecondaryTarget | undefined {
  if (!isSecondaryTarget(targetId, firedTargetIds, primaryTargets))
    return undefined;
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
  firedTargetIds: readonly string[] | undefined,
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
    firedTargetIds,
    primaryTargetLimit(unit),
  );
}
