/**
 * The orders that change how a unit stands: an ECM suite's mode, shutting down
 * or starting up, and dodging. MegaMek 48fcb2f64a1b.
 */
import {
  GameEventType,
  GamePhase,
  GameStatus,
  UNIT_ORDERS,
  type IGameSession,
  type IUnitGameState,
  type UnitOrder,
} from '@/types/gameplay';

import { deriveTargetIsAirborne } from './combatAirborne';
import {
  ecmSuiteMode,
  hasSwitchableStealthArmor,
  intactECMSuites,
  type ECMMode,
} from './electronicWarfare';
import { createEventBase } from './gameEvents/base';
import {
  getActivePhaseUnitId,
  isActivationComplete,
  PHASE_LOCK_EVENTS,
} from './gameSessionActivation';
import { appendEvent, passPhaseActivation } from './gameSessionCore';
import { infantryKind } from './infantry/identity';
import { physicalAttackDeclarationsForTurn } from './physicalAttacks';
import { isEarlyPhysical } from './physicalTiming';
import { calculateDodgeManeuverModifier } from './spaModifiers/abilityModifiers';
import { unitAbilityIds } from './spaModifiers/canonicalize';

const ECM_ORDER_MODES = {
  ecm: 'ecm',
  eccm: 'eccm',
  'ecm-off': 'off',
} as const satisfies Partial<Record<UnitOrder, ECMMode>>;

const ECM_MODE_NAMES: Readonly<Record<ECMMode, string>> = {
  ecm: 'ECM',
  eccm: 'ECCM',
  off: 'Off',
};

function isECMOrder(order: UnitOrder): order is keyof typeof ECM_ORDER_MODES {
  return order in ECM_ORDER_MODES;
}

/**
 * Whether the suite may be ordered to `mode`. MegaMek gives ECCM only with
 * TacOps ECCM, which is off by default (GameOptions.java:145); it is offered
 * here all the same. A Nova CEWS has none (Entity.java:14726), and a suite is
 * not switched off under stealth armor that is on or going on
 * (ServerHelper.java:444-453).
 */
function mayOrderECMMode(unit: IUnitGameState, mode: ECMMode): boolean {
  const [suite] = intactECMSuites(unit);
  if (!suite || unit.shutdown) return false;
  if (mode === (unit.pendingECMMode ?? ecmSuiteMode(unit, suite))) return false;
  if (mode === 'eccm') return !/nova|ncews/i.test(suite.sourceEquipmentId);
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
 * (MovementDisplay.java:4172-4197); infantry has neither, and nothing shuts
 * down in the air here, where no crash is played. A dodge is a standing
 * 'Mech's physical attack and needs Dodge Maneuver (PhysicalDisplay.java:504).
 */
export function mayGiveUnitOrder(
  session: IGameSession,
  unitId: string | null | undefined,
  order: UnitOrder,
): boolean {
  const { phase, status, units } = session.currentState;
  const unit = unitId ? units[unitId] : undefined;
  if (
    !unit ||
    status !== GameStatus.Active ||
    PHASE_LOCK_EVENTS[phase] === undefined ||
    isActivationComplete(unit) ||
    getActivePhaseUnitId(session) !== unit.id
  ) {
    return false;
  }
  if (isECMOrder(order)) return mayOrderECMMode(unit, ECM_ORDER_MODES[order]);
  switch (order) {
    case 'shut-down':
      return (
        phase === GamePhase.Movement &&
        !unit.shutdown &&
        !infantryKind({
          unitType: unit.unitType,
          combatStateKind: unit.combatState?.kind,
        }) &&
        deriveTargetIsAirborne(unit) !== true &&
        unit.isAirborne !== true
      );
    case 'start-up':
      return phase === GamePhase.Movement && unit.manualShutdown === true;
    case 'dodge':
      return (
        phase === GamePhase.PhysicalAttack &&
        !isEarlyPhysical(session.currentState) &&
        !unit.prone &&
        !unit.shutdown &&
        calculateDodgeManeuverModifier(
          unitAbilityIds(unit),
          true,
          unit.unitType,
        ) !== null &&
        physicalAttackDeclarationsForTurn(
          session.events,
          session.currentState.turn,
          unit.id,
        ).length === 0
      );
  }
}

/** Every order the unit may be given now. */
export function availableUnitOrders(
  session: IGameSession,
  unitId: string | null | undefined,
): readonly UnitOrder[] {
  return UNIT_ORDERS.filter((order) =>
    mayGiveUnitOrder(session, unitId, order),
  );
}

/**
 * The session with the order recorded, or unchanged if it may not be given.
 * Every order but an ECM mode also ends the unit's activation.
 */
export function giveUnitOrder(
  session: IGameSession,
  unitId: string,
  order: UnitOrder,
): IGameSession {
  if (!mayGiveUnitOrder(session, unitId, order)) return session;
  const { turn, phase } = session.currentState;
  const acted = isECMOrder(order)
    ? session
    : passPhaseActivation(session, unitId);
  return appendEvent(acted, {
    ...createEventBase(
      session.id,
      acted.events.length,
      GameEventType.UnitOrderGiven,
      turn,
      phase,
      unitId,
    ),
    payload: { unitId, order },
  });
}

/** What the unit's ECM suite and dodge read as, for a unit's details. */
export function unitSystemStatus(unit: IUnitGameState): readonly string[] {
  const [suite] = intactECMSuites(unit);
  const lines: string[] = [];
  if (suite) {
    const pending = unit.pendingECMMode;
    lines.push(
      `ECM Suite: ${ECM_MODE_NAMES[ecmSuiteMode(unit, suite)]}` +
        (pending ? `, ${ECM_MODE_NAMES[pending]} from next turn` : ''),
    );
  }
  if (unit.isDodging) lines.push('Dodging');
  return lines;
}

/** The unit's state after an order, as the order's event records it. */
export function unitAfterOrder(
  unit: IUnitGameState,
  order: UnitOrder,
): IUnitGameState {
  if (isECMOrder(order)) {
    const [suite] = intactECMSuites(unit);
    const mode = ECM_ORDER_MODES[order];
    const present = suite && ecmSuiteMode(unit, suite);
    return { ...unit, pendingECMMode: mode === present ? undefined : mode };
  }
  switch (order) {
    case 'shut-down':
      return { ...unit, shutdown: true, manualShutdown: true };
    // An EMP still holds the reactor down (Entity.java:1958-1969).
    case 'start-up':
      return {
        ...unit,
        manualShutdown: false,
        shutdown: (unit.empShutdownTurns ?? 0) > 0,
      };
    case 'dodge':
      return { ...unit, isDodging: true };
  }
}
