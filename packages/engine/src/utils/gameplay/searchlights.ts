/**
 * Searchlights in a battle fought in the dark. MegaMek 48fcb2f64: every
 * 'Mech and vehicle has one (Mek.java:7371, Tank.java:3251), as does any unit
 * with the quirk (TWGameManager.java:26439) or a mounted light
 * (Entity.java:12543-12550). Lights start on (TWGameManager.java:1598-1615),
 * a unit with its light on is lit, and it may light up an enemy for a phase
 * (SearchlightAttackAction.java:80-168).
 *
 * Only a battle whose opening carries `searchlights` has any of this, so a
 * battle recorded earlier plays and replays as it did.
 *
 * One difference from MegaMek: a shot declared before the light keeps the
 * number it was declared with, where MegaMek counts a declared light for
 * every shot of the phase (AbstractAttackAction.java:152-162).
 */
import type {
  IDamageAppliedPayload,
  IEquipmentOrder,
  IGameConfig,
  IGameCreatedPayload,
  IGameState,
  IGameUnit,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';
import type {
  IEquipmentSwitchedPayload,
  ISearchlightCheckedPayload,
} from '@/types/gameplay/GameSessionStatusEvents';

import { FiringArc } from '@/types/gameplay';
import {
  GameEventType,
  GamePhase,
} from '@/types/gameplay/GameSessionCoreTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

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
import { withBattleQuirks } from './quirkModifiers/battleQuirks';
import { hasQuirk } from './quirkModifiers/catalog';
import { getUnitOperability } from './unitOperability';
import {
  attackerArcContextFromUnitState,
  resolveAttackerTorsoFacing,
} from './weaponMountFiringArc';

/** The `weaponId` of the order that switches a unit's own light. */
export const SEARCHLIGHT_ORDER_ID = 'searchlight';
/** The `weaponId` of a light-up order: `light:<targetId>`. */
const LIGHT_UP_PREFIX = 'light:';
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

const VEHICLE_TYPES: ReadonlySet<string> = new Set([
  UnitType.VEHICLE,
  UnitType.VTOL,
  UnitType.SUPPORT_VEHICLE,
]);

/** 'Mechs and vehicles carry a light without mounting or quirk. */
export function lightsByItself(unitType: string | undefined): boolean {
  return (
    isBattleMechLikeUnitType(unitType) || VEHICLE_TYPES.has(unitType ?? '')
  );
}

/** What the opening of a new battle records about searchlights. */
export function searchlightOpening(
  config: Pick<IGameConfig, 'environmentalConditions'>,
): { readonly searchlights?: true } {
  const light = config.environmentalConditions?.light;
  // Older setups said dawn for dusk and night for a full moon.
  const dusk = light === 'dusk' || light === 'dawn';
  return dusk || (light && SEARCHLIGHT_LIGHTS.has(light))
    ? { searchlights: true }
    : {};
}

/** Every light of a dark battle starts on. */
export function withSearchlights(
  states: Record<string, IUnitGameState>,
  { searchlights, units, config }: IGameCreatedPayload,
): Record<string, IUnitGameState> {
  if (!searchlights) return states;
  const next = { ...states };
  for (const recorded of units) {
    const unit = withBattleQuirks(recorded, config?.optionalRules);
    const state = next[unit.id];
    if (state && carriesSearchlight(unit))
      next[unit.id] = { ...state, searchlight: 'on' };
  }
  return next;
}

export function carriesSearchlight(
  unit: Pick<
    IGameUnit,
    'unitType' | 'vehicleInit' | 'unitQuirks' | 'hasSearchlight'
  >,
): boolean {
  return (
    unit.vehicleInit !== undefined ||
    lightsByItself(unit.unitType) ||
    unit.hasSearchlight === true ||
    hasQuirk(unit.unitQuirks ?? [], 'searchlight')
  );
}

/** Lit by its own light, or by another's for this phase. */
export function isLit(
  unit: Pick<IUnitGameState, 'searchlight' | 'isIlluminated'>,
): boolean {
  return unit.searchlight === 'on' || unit.isIlluminated === true;
}

/** Another's light lasts for one phase (TWGameManager.java:1616-1618). */
export function withoutSearchlightGlare<
  T extends Pick<IUnitGameState, 'isIlluminated'>,
>(unit: T): T {
  if (unit.isIlluminated === undefined) return unit;
  const { isIlluminated: _, ...rest } = unit;
  return rest as T;
}

export function withoutSearchlightGlareIn(state: IGameState): IGameState {
  if (!Object.values(state.units).some((unit) => unit.isIlluminated))
    return state;
  return {
    ...state,
    units: Object.fromEntries(
      Object.entries(state.units).map(([id, unit]) => [
        id,
        withoutSearchlightGlare(unit),
      ]),
    ),
  };
}

/** The order id that lights up a target. */
export function lightUpOrderId(targetId: string): string {
  return `${LIGHT_UP_PREFIX}${targetId}`;
}

/** The target of a light-up order; undefined for any other order. */
export function lightUpTargetOf(
  weaponId: string | undefined,
): string | undefined {
  return weaponId?.startsWith(LIGHT_UP_PREFIX)
    ? weaponId.slice(LIGHT_UP_PREFIX.length)
    : undefined;
}

export function isSearchlightOrder(weaponId: string | undefined): boolean {
  return (
    weaponId === SEARCHLIGHT_ORDER_ID || lightUpTargetOf(weaponId) !== undefined
  );
}

/**
 * The units a beam lit, where hidden information keeps the lighter or the
 * order from the viewer. An order without a `weaponId` that lit nobody is the
 * Blue Shield's.
 */
export function litByUntoldOrder({
  unitId,
  weaponId,
  litUnitIds = [],
}: Partial<IEquipmentSwitchedPayload>): readonly string[] | undefined {
  const untold = !unitId || weaponId === undefined;
  return untold && litUnitIds.length > 0 ? litUnitIds : undefined;
}

/** Folds an EquipmentSwitched event that carries a searchlight order. */
export function applySearchlightOrder(
  state: IGameState,
  { unitId, weaponId, on, litUnitIds = [] }: IEquipmentSwitchedPayload,
): IGameState {
  const units = { ...state.units };
  if (weaponId === SEARCHLIGHT_ORDER_ID) {
    const unit = units[unitId];
    if (!unit?.searchlight || unit.searchlight === 'destroyed') return state;
    units[unitId] = { ...unit, searchlight: on ? 'on' : 'off' };
  } else {
    for (const id of litUnitIds) {
      const unit = units[id];
      if (unit) units[id] = { ...unit, isIlluminated: true };
    }
  }
  return { ...state, units };
}

export function applySearchlightChecked(
  state: IGameState,
  { unitId, destroyed }: ISearchlightCheckedPayload,
): IGameState {
  const unit = state.units[unitId];
  if (!unit || !destroyed) return state;
  return {
    ...state,
    units: {
      ...state.units,
      [unitId]: { ...unit, searchlight: 'destroyed' },
    },
  };
}

/** What a searchlight order reads as in the event log. */
export function searchlightOrderText(
  weaponId: string,
  on: boolean,
  nameOf: (unitId: string) => string,
): string {
  return weaponId === SEARCHLIGHT_ORDER_ID
    ? `switches its searchlight ${on ? 'on' : 'off'}`
    : `lights up ${nameOf(lightUpTargetOf(weaponId) ?? '')}`;
}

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
