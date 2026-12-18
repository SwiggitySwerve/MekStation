import type {
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IPhysicalDisplacement,
} from '@/types/gameplay';

import type { D6Roller } from './diceTypes';

import { coordToKey } from './hexMath';
import { gridForForcedMovement } from './movement/occupancy';
import {
  computeBreakGrappleDisplacementOutcome,
  computeChargeDisplacementOutcome,
  computeDfaDisplacementOutcome,
  computeDisplacementWithDominoChain,
  computeMissedChargeDisplacement,
  computePushDisplacementOutcome,
  type IDisplacementBlockerStepOutDecision,
  type PhysicalAttackType,
} from './physicalAttacks';

type UnitState = IGameSession['currentState']['units'][string];
type UnitMap = IGameSession['currentState']['units'];

interface IResolvedPhysicalDisplacementOutcome {
  readonly displacements: readonly IPhysicalDisplacement[];
  readonly impossibleDisplacementDestroyedUnitId?: string;
}

/**
 * Sequenced matches pass `liveUnits`. The stored terrain grid keeps stale or
 * null occupant ids, so occupancy is rebuilt from the current positions at
 * every resolution, as MegaMek reads the live entities in the hex
 * (Compute.java:638 at 48fcb2f64). No displacement then ends with two
 * independent ground units in one hex. Without `liveUnits`, legacy and
 * simulation callers keep the supplied grid and their exact outcomes.
 *
 * @spec openspec/changes/show-movement-consequences/specs/movement-system/spec.md
 */
export function computeResolvedPhysicalDisplacementOutcome(options: {
  readonly grid?: IHexGrid;
  readonly attackType: PhysicalAttackType;
  readonly attacker: UnitState;
  readonly target: UnitState;
  readonly hit: boolean;
  readonly d6Roller: D6Roller;
  readonly friendlyUnitIds?: readonly string[];
  readonly targetSourceContainsGroundedDropShip?: boolean;
  readonly blockerStepOutDecision?: IDisplacementBlockerStepOutDecision;
  readonly liveUnits?: UnitMap;
}): IResolvedPhysicalDisplacementOutcome {
  if (!options.grid) {
    return { displacements: [] };
  }
  if (!options.liveUnits) {
    return displacementOutcomeOnGrid(options, options.grid);
  }
  const grid = gridForForcedMovement(options.grid, options.liveUnits);
  const outcome = displacementOutcomeOnGrid(options, grid);
  return {
    ...outcome,
    displacements: withoutSharedFollowThrough(
      outcome,
      options.attacker,
      options.target.position,
      grid.displacementOccupants,
    ),
  };
}

function displacementOutcomeOnGrid(
  options: Parameters<typeof computeResolvedPhysicalDisplacementOutcome>[0],
  grid: IHexGrid,
): IResolvedPhysicalDisplacementOutcome {
  const { attackType, attacker, d6Roller, friendlyUnitIds, hit, target } =
    options;

  if (!hit && attackType === 'charge') {
    const destination = computeMissedChargeDisplacement(
      grid,
      attacker.id,
      attacker.position,
      attacker.facing,
      d6Roller,
    );
    if (
      destination.q === attacker.position.q &&
      destination.r === attacker.position.r
    ) {
      return { displacements: [] };
    }
    const displacements = computeDisplacementWithDominoChain({
      grid,
      unitId: attacker.id,
      from: attacker.position,
      to: destination,
      reason: 'charge_miss',
      blockerStepOutDecision: options.blockerStepOutDecision,
    });
    return {
      displacements: displacements ?? [],
    };
  }

  if (attackType === 'dfa') {
    return computeDfaDisplacementOutcome({
      grid,
      attackerId: attacker.id,
      attackerPosition: attacker.position,
      attackerFacing: attacker.facing,
      targetId: target.id,
      targetPosition: target.position,
      hit,
      targetFriendlyUnitIds: friendlyUnitIds,
      targetSourceContainsGroundedDropShip:
        options.targetSourceContainsGroundedDropShip,
      blockerStepOutDecision: options.blockerStepOutDecision,
    });
  }

  if (hit && attackType === 'charge') {
    return computeChargeDisplacementOutcome({
      grid,
      attackerId: attacker.id,
      attackerPosition: attacker.position,
      attackerFacing: attacker.facing,
      targetId: target.id,
      targetPosition: target.position,
      blockerStepOutDecision: options.blockerStepOutDecision,
    });
  }

  if (hit && attackType === 'break-grapple') {
    return computeBreakGrappleDisplacementOutcome({
      grid,
      attackerId: attacker.id,
      targetId: target.id,
      attackerPosition: attacker.position,
      targetPosition: target.position,
      attackerIsGrappleAttacker: attacker.isGrappleAttacker,
    });
  }

  if (!hit || attackType !== 'push') {
    return { displacements: [] };
  }

  return computePushDisplacementOutcome({
    grid,
    attackerId: attacker.id,
    attackerPosition: attacker.position,
    attackerFacing: attacker.facing,
    targetId: target.id,
    targetPosition: target.position,
    blockerStepOutDecision: options.blockerStepOutDecision,
  });
}

/**
 * The attacker follows into the target's hex only when that hex empties.
 * A unit left there (a second unit stacked with the target) holds a
 * charging or pushing attacker in place. A missed DFA still falls, in its
 * own hex.
 */
function withoutSharedFollowThrough(
  outcome: IResolvedPhysicalDisplacementOutcome,
  attacker: UnitState,
  targetHex: IHexCoordinate,
  occupants: ReadonlyMap<string, readonly string[]>,
): readonly IPhysicalDisplacement[] {
  const key = coordToKey(targetHex);
  const leaving = new Set(
    outcome.displacements
      .filter((displacement) => coordToKey(displacement.from) === key)
      .map((displacement) => displacement.unitId),
  );
  const remains = (occupants.get(key) ?? []).some(
    (id) =>
      id !== attacker.id &&
      id !== outcome.impossibleDisplacementDestroyedUnitId &&
      !leaving.has(id),
  );
  if (!remains) return outcome.displacements;
  return outcome.displacements.flatMap((displacement) => {
    if (
      displacement.unitId !== attacker.id ||
      coordToKey(displacement.to) !== key
    ) {
      return [displacement];
    }
    return displacement.reason === 'dfa_miss'
      ? [{ ...displacement, to: displacement.from }]
      : [];
  });
}

export function dfaMissDropsAttacker(
  displacements: readonly IPhysicalDisplacement[],
  attackerId: string,
): boolean {
  return displacements.some(
    (displacement) =>
      displacement.unitId === attackerId && displacement.reason === 'dfa_miss',
  );
}

export function friendlyUnitIdsForDisplacement(
  units: UnitMap,
  displacedUnit: UnitState,
): readonly string[] {
  return Object.values(units)
    .filter(
      (unit) =>
        unit.id !== displacedUnit.id && unit.side === displacedUnit.side,
    )
    .map((unit) => unit.id);
}
