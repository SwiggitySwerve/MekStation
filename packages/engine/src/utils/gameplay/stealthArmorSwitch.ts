/** The order that switches a unit's stealth armor off or on. */
import {
  GameEventType,
  GameStatus,
  type IGameSession,
  type IUnitGameState,
} from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import {
  hasECMSuiteForStealth,
  hasSwitchableStealthArmor,
} from './electronicWarfare';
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
 * Whether the unit may be told to switch now: in its own activation, and only
 * with an ECM suite left and not ordered off, without which it is off
 * (ServerHelper.java:468-477).
 */
export function mayOrderStealthArmorSwitch(
  session: IGameSession,
  unitId: string | null | undefined,
): boolean {
  const { phase, status, units } = session.currentState;
  const unit = unitId ? units[unitId] : undefined;
  return (
    unit !== undefined &&
    status === GameStatus.Active &&
    PHASE_LOCK_EVENTS[phase] !== undefined &&
    hasSwitchableStealthArmor(unit) &&
    getUnitOperability(unit).canAct &&
    !isActivationComplete(unit) &&
    getActivePhaseUnitId(session) === unit.id &&
    unit.pendingECMMode !== 'off' &&
    hasECMSuiteForStealth(unit)
  );
}

/** The session with the order recorded, or unchanged if it may not be given. */
export function orderStealthArmor(
  session: IGameSession,
  unitId: string,
  on: boolean,
): IGameSession {
  const { units } = session.currentState;
  if (
    !mayOrderStealthArmorSwitch(session, unitId) ||
    orderedStealthArmorOn(entryAt(units, unitId)) === on
  ) {
    return session;
  }
  const { turn, phase } = session.currentState;
  return appendEvent(session, {
    ...createEventBase(
      session.id,
      session.events.length,
      GameEventType.StealthArmorSwitched,
      turn,
      phase,
      unitId,
    ),
    payload: { unitId, on },
  });
}
