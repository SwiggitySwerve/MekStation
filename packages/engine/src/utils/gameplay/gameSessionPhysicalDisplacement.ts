import type {
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IPhysicalDisplacement,
} from '@/types/gameplay';

import type { D6Roller } from './diceTypes';

import { coordToKey } from './hexMath';
import {
  gridForForcedMovement,
  unitsAfterDisplacements,
} from './movement/occupancy';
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
 * (Compute.java:638 at 48fcb2f64). No displacement then breaks the stacking
 * limits. The automatic simulator passes them too. Without `liveUnits`, legacy callers keep the supplied grid and their
 * exact outcomes.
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
    displacements: withFollowThrough(outcome, {
      grid: options.grid,
      units: options.liveUnits,
      attackerId: options.attacker.id,
      targetHex: options.target.position,
    }),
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
 * The attacker follows into the target's hex. Whoever then breaks the
 * stacking limits there is pushed on (TWGameManager.java:16338-16339,
 * 17061-17070). With nowhere to push that unit, a charging or pushing
 * attacker stays where it was, and a missed DFA falls in its own hex.
 */
function withFollowThrough(
  outcome: IResolvedPhysicalDisplacementOutcome,
  battle: {
    readonly grid: IHexGrid;
    readonly units: UnitMap;
    readonly attackerId: string;
    readonly targetHex: IHexCoordinate;
  },
): readonly IPhysicalDisplacement[] {
  const { attackerId, targetHex, units } = battle;
  const key = coordToKey(targetHex);
  const follows = outcome.displacements.find(
    ({ to, unitId }) => unitId === attackerId && coordToKey(to) === key,
  );
  if (!follows) return outcome.displacements;
  const before = outcome.displacements.filter((entry) => entry !== follows);
  const lost = outcome.impossibleDisplacementDestroyedUnitId;
  const standing = Object.values(unitsAfterDisplacements(units, before)).filter(
    ({ id }) => id !== lost,
  );
  const chain = computeDisplacementWithDominoChain({
    ...follows,
    grid: gridForForcedMovement(battle.grid, standing),
    reason: follows.reason as 'push' | 'charge' | 'dfa' | 'dfa_miss',
  });
  if (chain) return [...before, ...chain];
  return follows.reason === 'dfa_miss'
    ? [...before, { ...follows, to: follows.from }]
    : before;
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
