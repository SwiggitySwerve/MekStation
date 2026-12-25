/**
 * What searchlights do in a running battle: the orders a unit may give, whom a
 * light-up lights, and the roll for a light that was hit. The rules and the
 * recorded state are in `searchlights.ts`, which the state reducer reads, so
 * that file must not import the session.
 */
import type {
  IDamageAppliedPayload,
  IEquipmentOrder,
  IGameCreatedPayload,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';
import type { IEquipmentSwitchedPayload } from '@/types/gameplay/GameSessionStatusEvents';

import { FiringArc } from '@/types/gameplay';
import {
  GameEventType,
  GamePhase,
} from '@/types/gameplay/GameSessionCoreTypes';

import type { DiceRoller } from './diceTypes';
import type { IOrderLog } from './orderLog';

import { SEARCHLIGHT_LIGHTS } from './environmentalModifiers';
import { determineArc } from './firingArcs';
import { createEventBase } from './gameEvents/base';
import { appendEvent } from './gameSessionEvents';
import { hexDistance, hexEquals } from './hexMath';
import { hexLineWithPerpendicularNudge } from './lineOfSight.geometry';
import {
  calculateOccupiedLOS,
  resolveOccupiedLineOfSightContext,
} from './lineOfSight.occupied';
import { boardOf, enemiesKnownTo, openingOf, orderNames } from './orderSight';
import {
  isLit,
  lightUpOrderId,
  lightUpTargetOf,
  SEARCHLIGHT_ORDER_ID,
} from './searchlights';
import { getUnitOperability } from './unitOperability';
import {
  attackerArcContextFromUnitState,
  resolveAttackerTorsoFacing,
} from './weaponMountFiringArc';

/** SearchlightAttackAction.java:111-113. */
const LIGHT_UP_RANGE = 30;
/** TWDamageManager.java:927-938, :1716. */
const DESTROYED_ON = 7;
/**
 * A 'Mech's torso or a vehicle's front or side (TWDamageManager.java:912-945,
 * :2830-2855).
 */
const HITTABLE: ReadonlySet<string> = new Set([
  'center_torso',
  'left_torso',
  'right_torso',
  'front',
  'left_side',
  'right_side',
]);

/** Whether one unit has a line of sight to another. */
function sightIn(
  log: IOrderLog,
  opening: IGameCreatedPayload,
): (from: IUnitGameState, to: IUnitGameState) => boolean {
  const context = resolveOccupiedLineOfSightContext({
    grid: boardOf(log, opening),
    units: log.currentState.units,
    rosterUnits: opening.units,
    optionalRules: opening.config.optionalRules,
  });
  return (from, to) =>
    calculateOccupiedLOS(context, from.position, to.position, from.id, to.id)
      .hasLOS;
}

/**
 * The enemies the unit may light up: in the front arc of its torso or turret,
 * within 30 hexes and in its sight, and under fog only one its side sees.
 * Only a light that would change a number is offered.
 */
function lightUpTargets(
  log: IOrderLog,
  unit: IUnitGameState,
): readonly IUnitGameState[] {
  const recorded = openingOf(log);
  const light = recorded?.config.environmentalConditions?.light;
  const stunned =
    unit.combatState?.kind === 'vehicle' &&
    unit.combatState.state.motive.crewStunnedPhases > 0;
  if (!recorded || !light || !SEARCHLIGHT_LIGHTS.has(light) || stunned)
    return [];
  const arcFrom = {
    unitId: unit.id,
    coord: unit.position,
    facing: resolveAttackerTorsoFacing(
      attackerArcContextFromUnitState(unit.id, unit),
    ),
    prone: false,
  };
  const inReach = (target: IUnitGameState): boolean =>
    !isLit(target) &&
    hexDistance(unit.position, target.position) <= LIGHT_UP_RANGE &&
    determineArc(arcFrom, target.position).arc === FiringArc.Front;
  const near = enemiesKnownTo(log, unit).filter(inReach);
  if (near.length === 0) return [];
  const sees = sightIn(log, recorded);
  return near.filter((target) => sees(unit, target));
}

/**
 * The searchlight orders of a unit that has its activation: its own light in
 * movement, before it declares a move (MovePathHandler.java:3091), and a
 * light-up once in its weapon or physical attack activation.
 */
export function searchlightOrders(
  log: IOrderLog,
  unit: IUnitGameState,
): readonly IEquipmentOrder[] {
  const { phase, turn } = log.currentState;
  if (!unit.searchlight || unit.searchlight === 'destroyed') return [];
  const given = (type: GameEventType) =>
    log.events.filter(
      (event) =>
        event.turn === turn &&
        event.phase === phase &&
        event.type === type &&
        (event.payload as { unitId?: string }).unitId === unit.id,
    );
  if (phase === GamePhase.Movement) {
    if (given(GameEventType.MovementDeclared).length > 0) return [];
    const on = unit.searchlight === 'off';
    return [
      {
        weaponId: SEARCHLIGHT_ORDER_ID,
        on,
        label: `Searchlight ${on ? 'On' : 'Off'}`,
        detail: on
          ? 'The unit is lit, and pays no extra MP for a full moon or a moonless night.'
          : 'The unit is no longer lit, and pays the darkness MP again.',
      },
    ];
  }
  const attacking =
    phase === GamePhase.WeaponAttack || phase === GamePhase.PhysicalAttack;
  const used = given(GameEventType.EquipmentSwitched).some(
    (event) =>
      lightUpTargetOf((event.payload as IEquipmentSwitchedPayload).weaponId) !==
      undefined,
  );
  if (!attacking || used || unit.searchlight !== 'on') return [];
  const targets = lightUpTargets(log, unit);
  const names = orderNames(log, targets);
  return targets.map(({ id }, index) => ({
    weaponId: lightUpOrderId(id),
    on: true,
    label: `Light Up ${names[index]}`,
    detail:
      'Lit for this phase, with every unit in between: easier to hit in the dark.',
  }));
}

/**
 * Who a light-up lights: every other unit in the hexes from the lighter to the
 * target that the lighter can see (SearchlightAttackAction.java:127-168). A
 * line along a hexside takes the hexes on both sides.
 */
export function litByOrder(
  log: IOrderLog,
  unitId: string,
  weaponId: string | undefined,
): readonly string[] | undefined {
  const targetId = lightUpTargetOf(weaponId);
  if (targetId === undefined) return undefined;
  const recorded = openingOf(log);
  const unit = log.currentState.units[unitId];
  const target = log.currentState.units[targetId];
  if (!recorded || !unit || !target) return undefined;
  const hexes = ([-1, 1] as const).flatMap((side) =>
    hexLineWithPerpendicularNudge(unit.position, target.position, side),
  );
  const sees = sightIn(log, recorded);
  return Object.values(log.currentState.units)
    .filter(
      (other) =>
        other.id !== unitId &&
        getUnitOperability(other).onField &&
        hexes.some((hex) => hexEquals(hex, other.position)) &&
        sees(unit, other),
    )
    .map(({ id }) => id);
}

/** Where the hits not yet rolled for start in a log. */
function unrolledFrom(events: ICombatLog['events']): number {
  let from = events.length;
  while (
    from > 0 &&
    events[from - 1]?.type !== GameEventType.PhaseChanged &&
    events[from - 1]?.type !== GameEventType.SearchlightChecked
  )
    from--;
  return from;
}

/**
 * The end of a phase: each hit of the phase on a torso, or a vehicle's front
 * or side, rolls 2d6 against the light there, and 7 or more destroys it. A
 * destroyed light is not rolled for again. A log without PhaseChanged says in
 * `since` where the unrolled hits start.
 */
export function checkSearchlights<Log extends ICombatLog>(
  session: Log,
  diceRoller: DiceRoller,
  since = unrolledFrom(session.events),
): Log {
  let current = session;
  for (const { type, payload } of session.events.slice(since)) {
    if (type !== GameEventType.DamageApplied) continue;
    const { unitId, location, damage } = payload as IDamageAppliedPayload;
    const light = current.currentState.units[unitId]?.searchlight;
    if (
      !light ||
      light === 'destroyed' ||
      damage <= 0 ||
      !HITTABLE.has(location.replace(/_rear$/, ''))
    )
      continue;
    const roll = diceRoller().total;
    current = appendEvent(current, {
      ...createEventBase(
        current.id,
        current.events.length,
        GameEventType.SearchlightChecked,
        current.currentState.turn,
        current.currentState.phase,
        unitId,
      ),
      payload: {
        unitId,
        location,
        roll,
        destroyed: roll >= DESTROYED_ON,
      },
    });
  }
  return current;
}
