/**
 * The units a skid or sideslip can meet, and the numbers rolled for them
 * (MegaMek 48fcb2f64 TWGameManager.java:5060-5200).
 */
import {
  FiringArc,
  GameEventType,
  type IGameSession,
  type IHexCoordinate,
  type IPendingPSR,
  type IUnitGameState,
} from '@/types/gameplay';

import type { ISlideBattle } from './gameSessionSlideBattle';
import type { ISlideObstacle } from './movement/skidSlide';

import { determineArc } from './firingArcs';
import { forecastPsrTargetNumber } from './movement/movementCheckForecast';
import { squadAltitude } from './movement/squadFlight';
import { physicalAttackCircumstances } from './physicalAttacks/circumstances';
import { calculateTargetTerrainModifierFromHex } from './toHit/environmentModifiers';
import { drivingTarget } from './vehicleAirborneCrash';

const UNINTENDED_CHARGE_MODIFIER = 3;

/** How a slide treats a unit; undefined for one in the air above it. */
export function slideKindOf(
  unit: IUnitGameState,
): ISlideObstacle['kind'] | undefined {
  switch (unit.combatState?.kind) {
    case 'vehicle':
      return 'vehicle';
    case 'platoon':
    case 'squad':
      return 'infantry';
    case 'proto':
      return 'protomek';
    case 'aero':
      return unit.combatState.state.airborneState === 'airborne'
        ? undefined
        : 'vehicle';
    default:
      return 'mek';
  }
}

/** Every other unit on the board; one that has not moved may get away. */
export function obstaclesFor(
  session: IGameSession,
  unitId: string,
): readonly ISlideObstacle[] {
  const { turn, units } = session.currentState;
  const moved = new Set(
    session.events
      .filter(
        (event) =>
          event.turn === turn &&
          (event.type === GameEventType.MovementDeclared ||
            event.type === GameEventType.MovementLocked),
      )
      .map((event) => (event.payload as { readonly unitId: string }).unitId),
  );
  return Object.values(units).flatMap((other) => {
    const kind = slideKindOf(other);
    if (!kind || other.id === unitId || other.destroyed || other.hasRetreated) {
      return [];
    }
    return [
      {
        unitId: other.id,
        position: other.position,
        kind,
        altitude:
          other.combatState?.kind === 'vehicle'
            ? other.combatState.state.altitude
            : squadAltitude(other),
        canAvoid: !moved.has(other.id),
      },
    ];
  });
}

/** The driving or piloting target to get out of the way (processSkid :5075). */
export function avoidTarget(
  session: IGameSession,
  unitId: string,
): number | null {
  const state = session.currentState.units[unitId]!;
  if (!state.pilotConscious || state.shutdown) return null;
  if (state.combatState?.kind === 'vehicle') {
    const vehicle = state.combatState.state;
    return vehicle.motive.immobilized
      ? null
      : drivingTarget({ unit: state, vehicle });
  }
  const unit = session.units?.find((entry) => entry.id === unitId);
  const psr: IPendingPSR = {
    entityId: unitId,
    reason: 'Avoiding collision',
    additionalModifier: 0,
    triggerSource: 'skid',
  };
  return (
    forecastPsrTargetNumber(psr, {
      state,
      unit,
      optionalRules: session.config.optionalRules,
      // TWGameManager.java:5095 adds no terrain.
      ground: null,
    }) ?? null
  );
}

/**
 * To-hit number of the unintended charge (ChargeAttackAction.java:87-364):
 * piloting, both units' movement, the target's terrain and state, the skill
 * difference and +3.
 */
export function chargeTarget(
  session: IGameSession,
  { unitId, grid }: ISlideBattle,
  targetId: string,
  from: IHexCoordinate,
): number {
  const { units } = session.currentState;
  const attacker = units[unitId]!;
  const target = units[targetId]!;
  const skill = (id: string): number =>
    session.units?.find((entry) => entry.id === id)?.piloting ??
    units[id]?.piloting ??
    5;
  const facts = physicalAttackCircumstances(
    { ...attacker, position: from },
    target,
  );
  return (
    skill(unitId) +
    (facts.attackerMovementModifier ?? 0) +
    (facts.targetMovementModifier ?? 0) +
    (calculateTargetTerrainModifierFromHex(
      grid.hexes.get(`${target.position.q},${target.position.r}`),
    )?.value ?? 0) +
    (skill(unitId) - skill(targetId)) +
    (facts.targetProne ? -2 : 0) +
    (facts.targetImmobile ? -4 : 0) +
    UNINTENDED_CHARGE_MODIFIER
  );
}

/** The side of `unit` that faces `toward`. */
export function arcToward(
  unit: IUnitGameState,
  toward: IHexCoordinate,
): FiringArc {
  return determineArc(
    {
      unitId: unit.id,
      coord: unit.position,
      facing: unit.facing,
      prone: false,
    },
    toward,
  ).arc;
}
