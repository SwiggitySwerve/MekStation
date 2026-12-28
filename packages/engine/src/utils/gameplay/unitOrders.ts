import {
  GameEventType,
  GamePhase,
  GameStatus,
  UNIT_ORDERS,
  type IGameEvent,
  type IGameSession,
  type IGameState,
  type IHexGrid,
  type IUnitGameState,
  type IUnitOrderChoice,
  type OfferedUnitOrder,
  type UnitOrder,
} from '@/types/gameplay';

import type { D6Roller } from './diceTypes';
import type { IOrderLog } from './orderLog';

import { isInFlight } from './aerospace/flightStatus';
import { clearableRotaryJams, mayWorkOnJam } from './autocannonJam';
import { deriveTargetIsAirborne } from './combatAirborne';
import { crewFatigueStatus } from './crewFatigue';
import { crewLosses } from './crewSeats';
import { chargesToSetOff, mayOrderDemolition } from './demolitionOrders';
/**
 * The orders that change how a unit stands: an ECM suite's mode, the range its
 * Variable Range Targeting is set to, shutting down or starting up, dodging,
 * clearing a jam, setting off suicide implants and laying
 * demolition charges (`demolitionOrders.ts`). MegaMek 48fcb2f64a1b.
 */
import {
  demolitionStatus,
  isCharge,
  isDemolitionOrder,
  type DemolitionOrder,
} from './demolitionState';
import {
  ecmSuiteMode,
  hasSwitchableStealthArmor,
  intactECMSuites,
  type ECMMode,
} from './electronicWarfare';
import {
  choosesGhostTarget,
  ghostTargetSwitches,
  isGhostTargetMode,
} from './electronicWarfare/ghostTargets';
import { createEventBase } from './gameEvents/base';
import {
  getActivePhaseUnitId,
  isActivationComplete,
  PHASE_LOCK_EVENTS,
} from './gameSessionActivation';
import { appendEvent, passPhaseActivation } from './gameSessionCore';
import { GHOST_TARGET_GEAR_NAME } from './ghostTargetState';
import {
  carriesSuicideImplants,
  infantryKind,
  isDetonationOrder,
} from './infantry/identity';
import { livingTroopers, mostDetonating } from './infantry/smallUnitLocations';
import {
  afterMineLayingOrder,
  isMineLayingOrder,
  mayOrderMineLaying,
  mineLayingStatus,
} from './minefields/mineDispensers';
import { layMinesAfterMove, layMinesByOrder } from './minefields/mineLaying';
import { hasPoorPerformance } from './movement/poorPerformance';
import { physicalAttackDeclarationsForTurn } from './physicalAttacks';
import { canDodge } from './physicalTiming';
import { UNIT_QUIRK_IDS, hasQuirk } from './quirkModifiers/catalog';
import { type VariableRangeMode } from './quirkModifiers/types';
import { shieldStatusLines } from './shields';
import { shutdownLandingEvents } from './shutdownLanding';
import { heldDownByShock } from './tasers';
import { isDropShipUnit } from './unitFootprint';

const ECM_ORDER_MODES = {
  ecm: 'ecm',
  eccm: 'eccm',
  'ecm-eccm': 'ecm-eccm',
  'ecm-off': 'off',
  'ghost-targets': 'ghost',
  'ecm-ghost': 'ecm-ghost',
  'eccm-ghost': 'eccm-ghost',
} as const satisfies Partial<Record<UnitOrder, ECMMode>>;

const ECM_MODE_NAMES: Readonly<Record<ECMMode, string>> = {
  ecm: 'ECM',
  eccm: 'ECCM',
  'ecm-eccm': 'ECM & ECCM',
  off: 'Off',
  ghost: 'Ghost Targets',
  'ecm-ghost': 'ECM & Ghost Targets',
  'eccm-ghost': 'ECCM & Ghost Targets',
};

const RANGE_NAMES: Readonly<Record<VariableRangeMode, string>> = {
  long: 'Long',
  short: 'Short',
};

const RANGE_ORDER_MODES = {
  'target-long': 'long',
  'target-short': 'short',
} as const satisfies Partial<Record<UnitOrder, VariableRangeMode>>;

function isRangeOrder(
  order: UnitOrder,
): order is keyof typeof RANGE_ORDER_MODES {
  return order in RANGE_ORDER_MODES;
}

function isECMOrder(order: UnitOrder): order is keyof typeof ECM_ORDER_MODES {
  return order in ECM_ORDER_MODES;
}

/**
 * Whether the suite may be ordered to `mode`. MegaMek gives ECCM only with
 * TacOps ECCM, which is off by default (GameOptions.java:145); it is offered
 * here all the same, and so is "ECM & ECCM", which an Angel suite alone has
 * under that option (Entity.java:14738-14744). A Nova CEWS has no ECCM
 * (Entity.java:14726), and a suite is not switched off under stealth armor that
 * is on or going on (ServerHelper.java:444-453). With the rule "Ghost Targets"
 * an Angel suite makes them beside its field and another suite in place of it
 * (Entity.java:14752-14762). A squad's suite is only on or off
 * (MiscType.java:11016,11048,11134,11169).
 */
function mayOrderECMMode(
  { ghostTargets }: IGameState,
  unit: IUnitGameState,
  mode: ECMMode,
): boolean {
  const [suite] = intactECMSuites(unit);
  if (!suite || unit.shutdown) return false;
  if (mode === (unit.pendingECMMode ?? ecmSuiteMode(unit, suite))) return false;
  if (unit.combatState?.kind === 'squad' && mode !== 'ecm' && mode !== 'off')
    return false;
  const nova = /nova|ncews/i.test(suite.sourceEquipmentId);
  if (mode === 'eccm') return !nova;
  if (isGhostTargetMode(mode))
    return (
      ghostTargets === true &&
      !nova &&
      (suite.type === 'angel') === (mode !== 'ghost')
    );
  if (mode === 'ecm-eccm') return suite.type === 'angel';
  return !(
    mode === 'off' &&
    hasSwitchableStealthArmor(unit) &&
    (unit.stealthArmorOn !== false || unit.pendingStealthArmorOn === true)
  );
}

/**
 * Whether the unit may be given `order` now: in its own activation.
 *
 * Shutting down and starting up are the unit's movement
 * (MovementDisplay.java:4172-4197); infantry has neither. In the air a VTOL
 * or WiGE vehicle that shuts down is forced to land, and an aircraft is out of
 * control; an AirMech cannot shut down there: MegaMek
 * takes the order but has no rule for what follows (TWGameManager.java:19256-19265). A dodge takes the place of the unit's physical attack, in
 * either part of the physical phase.
 *
 * Clearing a jammed Rotary autocannon is ordered as the unit moves and takes
 * its attacks (MovePathHandler.java:3068). The unit may still walk or stand
 * still (`jamClearingMove.ts`), prone or not, vehicle or 'Mech.
 *
 * Suicide implants are an attack of the weapon phase
 * (FiringDisplay.java:2485-2520), of `troopers` of a platoon or squad or of a
 * crew. They go off when the phase is resolved (`suicideImplants.ts`).
 */
export function mayGiveUnitOrder(
  session: IGameSession,
  unitId: string | null | undefined,
  order: UnitOrder,
  { troopers, charge }: IUnitOrderChoice = {},
): boolean {
  return (
    !!unitId &&
    getActivePhaseUnitId(session) === unitId &&
    mayOrderInActivation(session, unitId, order) &&
    (troopers === undefined ||
      (order === 'detonate' &&
        Number.isInteger(troopers) &&
        troopers > 0 &&
        troopers <= mostDetonating(session.currentState.units[unitId]))) &&
    (charge === undefined ||
      (order === 'detonate-charges' &&
        chargesToSetOff(session, session.currentState.units[unitId]).some(
          (each) => isCharge(each, charge),
        )))
  );
}

/** Whether the order is open to a unit in its activation. */
function mayOrderInActivation(
  log: IOrderLog,
  unitId: string,
  order: UnitOrder,
): boolean {
  const { phase, status, units } = log.currentState;
  const unit = units[unitId];
  if (
    !unit ||
    status !== GameStatus.Active ||
    PHASE_LOCK_EVENTS[phase] === undefined ||
    isActivationComplete(unit) ||
    choosesGhostTarget(log, unitId)
  ) {
    return false;
  }
  if (isECMOrder(order))
    return mayOrderECMMode(log.currentState, unit, ECM_ORDER_MODES[order]);
  if (isRangeOrder(order))
    return (
      hasQuirk(
        unit.unitQuirks ?? [],
        UNIT_QUIRK_IDS.VARIABLE_RANGE_TARGETING,
      ) &&
      RANGE_ORDER_MODES[order] !==
        (unit.pendingVariableRangeMode ?? unit.variableRangeMode ?? 'long')
    );
  if (isDemolitionOrder(order)) return mayOrderDemolition(log, unit, order);
  if (isMineLayingOrder(order))
    return mayOrderMineLaying(log.currentState, unit, order);
  switch (order) {
    case 'shut-down':
      return (
        phase === GamePhase.Movement &&
        !unit.shutdown &&
        !infantryKind({
          unitType: unit.unitType,
          combatStateKind: unit.combatState?.kind,
        }) &&
        (unit.combatState?.kind === 'vehicle' ||
          isInFlight(unit) ||
          (deriveTargetIsAirborne(unit) !== true && unit.isAirborne !== true))
      );
    case 'start-up':
      return phase === GamePhase.Movement && unit.manualShutdown === true;
    case 'clear-jam':
      return (
        phase === GamePhase.Movement &&
        mayWorkOnJam(unit) &&
        !unit.clearingJams &&
        clearableRotaryJams(unit).length > 0
      );
    case 'dodge':
      return (
        phase === GamePhase.PhysicalAttack &&
        canDodge(unit) &&
        physicalAttackDeclarationsForTurn(
          log.events,
          log.currentState.turn,
          unit.id,
        ).length === 0
      );
    case 'detonate':
      return (
        phase === GamePhase.WeaponAttack &&
        !unit.destroyed &&
        !unit.shutdown &&
        // SuicideImplantsAttackAction.java:179-199.
        unit.pilotConscious &&
        !unit.hasEjected &&
        !isDropShipUnit(unit) &&
        carriesSuicideImplants(unit)
      );
    case 'detonate-half':
      return (
        mayOrderInActivation(log, unitId, 'detonate') &&
        livingTroopers(unit.structure) > 1
      );
  }
}

/** Every order the unit may be given now. */
export function availableUnitOrders(
  session: IGameSession,
  unitId: string | null | undefined,
): readonly OfferedUnitOrder[] {
  return UNIT_ORDERS.filter(
    (order): order is OfferedUnitOrder =>
      order !== 'detonate-half' && mayGiveUnitOrder(session, unitId, order),
  );
}

/**
 * The record of an order in the phase of `log`, at place `sequence` of the log.
 */
function orderEvent(
  { id, currentState }: Pick<IOrderLog, 'id' | 'currentState'>,
  sequence: number,
  unitId: string,
  order: UnitOrder,
  { troopers, charge }: IUnitOrderChoice = {},
): IGameEvent {
  const { turn, phase } = currentState;
  return {
    ...createEventBase(
      id,
      sequence,
      GameEventType.UnitOrderGiven,
      turn,
      phase,
      unitId,
    ),
    payload: {
      unitId,
      order,
      ...(troopers !== undefined && { troopers }),
      ...(charge && { charge }),
    },
  };
}

/**
 * The event that records an ECM mode order of a unit that has its activation, or
 * undefined when it may not be given. The unit stays free to act.
 */
export function ecmOrderEvent(
  log: IOrderLog,
  unitId: string,
  order: keyof typeof ECM_ORDER_MODES,
): IGameEvent | undefined {
  return mayOrderInActivation(log, unitId, order)
    ? orderEvent(log, log.events.length, unitId, order)
    : undefined;
}

/**
 * The session with the order recorded, or unchanged if it may not be given.
 * An order that takes effect next turn, clearing a jam, exploding charges and
 * laying mines leave the unit free to act; the others also end the unit's
 * activation. Shutting down a flying vehicle also forces it down, which needs
 * dice: without them it is not ordered.
 */
export function giveUnitOrder(
  session: IGameSession,
  unitId: string,
  order: UnitOrder,
  dice?: { readonly d6Roller: D6Roller; readonly grid?: IHexGrid },
  choice?: IUnitOrderChoice,
): IGameSession {
  if (!mayGiveUnitOrder(session, unitId, order, choice)) return session;
  const unit = session.currentState.units[unitId];
  // A shut-down aircraft drifts out of control (gameSessionControlRolls.ts).
  const flying =
    order === 'shut-down' &&
    unit !== undefined &&
    !isInFlight(unit) &&
    deriveTargetIsAirborne(unit) === true;
  if (flying && !dice) return session;
  // Ordered before the activation passes, as a shot is: the last unit to act
  // reveals the attacks of the phase, and this is one of them.
  if (isDetonationOrder(order))
    return passPhaseActivation(
      appendEvent(
        session,
        orderEvent(session, session.events.length, unitId, order, choice),
      ),
      unitId,
    );
  if (order === 'lay-mines')
    return layMinesByOrder(session, unitId, dice?.grid);
  const acted =
    isECMOrder(order) ||
    isRangeOrder(order) ||
    order === 'clear-jam' ||
    order === 'detonate-charges' ||
    order === 'lay-mines-after-move'
      ? session
      : // Mines ordered for the end of the move go down before a shutdown
        // takes effect (MovePathHandler.java:3079,3317).
        layMinesAfterMove(
          passPhaseActivation(session, unitId),
          unitId,
          dice?.grid,
        );
  // The activation passed above; the order keeps the phase it was given in.
  const ordered = appendEvent(
    acted,
    orderEvent(session, acted.events.length, unitId, order, choice),
  );
  return flying && dice
    ? shutdownLandingEvents(ordered, unitId, dice).reduce(appendEvent, ordered)
    : ordered;
}

const SEARCHLIGHT_NAMES = {
  on: 'On',
  off: 'Off',
  destroyed: 'Destroyed',
} as const;

/**
 * What the unit's crew, ECM suite, range targeting, crew fatigue, searchlight,
 * dodge and shields read as, for a unit's details.
 */
export function unitSystemStatus(unit: IUnitGameState): readonly string[] {
  const [suite] = intactECMSuites(unit);
  const lines: string[] = [...crewLosses(unit)];
  if (unit.crewSwap === 'ordered')
    lines.push('Crew swaps seats at the end of the turn');
  if (suite) {
    const pending = unit.pendingECMMode;
    lines.push(
      `ECM Suite: ${ECM_MODE_NAMES[ecmSuiteMode(unit, suite)]}` +
        (pending ? `, ${ECM_MODE_NAMES[pending]} from next turn` : ''),
    );
  }
  if (
    hasQuirk(unit.unitQuirks ?? [], UNIT_QUIRK_IDS.VARIABLE_RANGE_TARGETING)
  ) {
    const pending = unit.pendingVariableRangeMode;
    lines.push(
      `Variable Range Targeting: ${RANGE_NAMES[unit.variableRangeMode ?? 'long']}` +
        (pending ? `, ${RANGE_NAMES[pending]} from next turn` : ''),
    );
  }
  const fatigue = crewFatigueStatus(unit);
  if (fatigue) lines.push(fatigue);
  if (unit.searchlight)
    lines.push(`Searchlight: ${SEARCHLIGHT_NAMES[unit.searchlight]}`);
  if (unit.isIlluminated) lines.push('Lit by a Searchlight');
  for (const gear of ghostTargetSwitches(unit)) {
    const on = unit.ghostTargetSwitches?.[gear] === true;
    const next = unit.pendingGhostTargetSwitches?.[gear] ?? on;
    if (on || next)
      lines.push(
        `${GHOST_TARGET_GEAR_NAME[gear]}: ${on ? 'Ghost Targets' : 'Command'}` +
          (next === on
            ? ''
            : `, ${next ? 'Ghost Targets' : 'Command'} from next turn`),
      );
  }
  if (unit.ghostTargetCover)
    lines.push(`Ghost Targets: +${unit.ghostTargetCover} to hit it this turn`);
  if (unit.ghostTargetJamming)
    lines.push(`Jammed: +${unit.ghostTargetJamming} on its shots this turn`);
  if (unit.isDodging) lines.push('Dodging');
  if (unit.clearingJams) lines.push('Clearing a Jam');
  const demolition = demolitionStatus(unit);
  if (demolition) lines.push(demolition);
  lines.push(...mineLayingStatus(unit));
  if (hasPoorPerformance(unit)) {
    lines.push(
      `Poor Performance: spent ${unit.movementMpLastTurn ?? 0} MP last turn, and goes faster than a walk only after spending all its walking MP`,
    );
  }
  return [...lines, ...shieldStatusLines(unit)];
}

/** The unit's state after an order, as the order's event records it. */
export function unitAfterOrder(
  unit: IUnitGameState,
  order: Exclude<UnitOrder, DemolitionOrder>,
): IUnitGameState {
  if (isECMOrder(order)) {
    const [suite] = intactECMSuites(unit);
    const mode = ECM_ORDER_MODES[order];
    const present = suite && ecmSuiteMode(unit, suite);
    return { ...unit, pendingECMMode: mode === present ? undefined : mode };
  }
  if (isRangeOrder(order)) {
    const mode = RANGE_ORDER_MODES[order];
    return {
      ...unit,
      pendingVariableRangeMode:
        mode === (unit.variableRangeMode ?? 'long') ? undefined : mode,
    };
  }
  if (isMineLayingOrder(order)) return afterMineLayingOrder(unit, order);
  switch (order) {
    case 'shut-down':
      return { ...unit, shutdown: true, manualShutdown: true };
    // An EMP or a taser still holds the reactor down (Entity.java:1958-1969).
    case 'start-up':
      return {
        ...unit,
        manualShutdown: false,
        shutdown: (unit.empShutdownTurns ?? 0) > 0 || heldDownByShock(unit),
      };
    case 'dodge':
      return { ...unit, isDodging: true };
    case 'clear-jam':
      return { ...unit, clearingJams: true };
    // Its record is what the weapon phase reads.
    case 'detonate':
    case 'detonate-half':
      return unit;
  }
}
