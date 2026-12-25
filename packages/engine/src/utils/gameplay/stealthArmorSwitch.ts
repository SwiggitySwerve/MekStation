/** The order that switches a unit's stealth armor off or on. */
import {
  GameEventType,
  GameStatus,
  type IGameEvent,
  type IGameSession,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import type { IOrderLog } from './orderLog';

import {
  hasECMSuiteForStealth,
  hasSwitchableStealthArmor,
} from './electronicWarfare';
import { openGhostTargetGear } from './electronicWarfare/ghostTargets';
import { createEventBase } from './gameEvents/base';
import {
  getActivePhaseUnitId,
  isActivationComplete,
  PHASE_LOCK_EVENTS,
} from './gameSessionActivation';
import { appendEvent } from './gameSessionCore';
import { getUnitOperability } from './unitOperability';

/** What the armor was last told to be, whether or not it has changed yet. */
export function orderedStealthArmorOn(unit: IUnitGameState): boolean {
  return unit.pendingStealthArmorOn ?? unit.stealthArmorOn !== false;
}

/**
 * Whether the unit may switch in its activation, which the caller establishes:
 * only with an ECM suite left and not ordered off, without which it is off
 * (ServerHelper.java:468-477).
 */
function maySwitchInActivation(state: IGameState, unitId: string): boolean {
  const { phase, status, units } = state;
  const unit = units[unitId];
  return (
    unit !== undefined &&
    status === GameStatus.Active &&
    PHASE_LOCK_EVENTS[phase] !== undefined &&
    hasSwitchableStealthArmor(unit) &&
    getUnitOperability(unit).canAct &&
    !isActivationComplete(unit) &&
    openGhostTargetGear(state, unit).length === 0 &&
    unit.pendingECMMode !== 'off' &&
    hasECMSuiteForStealth(unit)
  );
}

/** Whether the unit may be told to switch now: in its own activation. */
export function mayOrderStealthArmorSwitch(
  session: IGameSession,
  unitId: string | null | undefined,
): boolean {
  return (
    !!unitId &&
    getActivePhaseUnitId(session) === unitId &&
    maySwitchInActivation(session.currentState, unitId)
  );
}

/**
 * The event that records the order of a unit that has its activation, or
 * undefined when it may not be given or changes nothing.
 */
export function stealthArmorSwitchedEvent(
  log: IOrderLog,
  unitId: string,
  on: boolean,
): IGameEvent | undefined {
  if (
    !maySwitchInActivation(log.currentState, unitId) ||
    orderedStealthArmorOn(entryAt(log.currentState.units, unitId)) === on
  ) {
    return undefined;
  }
  const { turn, phase } = log.currentState;
  return {
    ...createEventBase(
      log.id,
      log.events.length,
      GameEventType.StealthArmorSwitched,
      turn,
      phase,
      unitId,
    ),
    payload: { unitId, on },
  };
}

/** The session with the order recorded, or unchanged if it may not be given. */
export function orderStealthArmor(
  session: IGameSession,
  unitId: string,
  on: boolean,
): IGameSession {
  if (getActivePhaseUnitId(session) !== unitId) return session;
  const event = stealthArmorSwitchedEvent(session, unitId, on);
  return event ? appendEvent(session, event) : session;
}
