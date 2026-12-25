import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

/**
 * The Flawed Cooling System quirk: a 'Mech that takes 20 damage in a phase,
 * falls or is the target of a physical attack may break its cooling, and then
 * makes 5 more heat every turn (MegaMek 48fcb2f64a1b
 * TWGameManager.java:17707-17767, HeatResolver.java:488-495).
 */
import {
  GameEventType,
  type ICoolingFlawCheckedPayload,
  type IGameState,
  type IPhysicalAttackDeclaredPayload,
  type IUnitFellPayload,
  type IUnitGameState,
} from '@/types/gameplay';

import type { DiceRoller } from './diceTypes';

import { createEventBase } from './gameEvents/base';
import { appendEvent } from './gameSessionEvents';
import { hasQuirk, UNIT_QUIRK_IDS } from './quirkModifiers/catalog';
import { checkSearchlights } from './searchlightOrders';

/** The heat a broken cooling system adds to each turn. */
export function flawedCoolingHeat(
  unit: Pick<IUnitGameState, 'coolingFlawActive'>,
): number {
  return unit.coolingFlawActive ? 5 : 0;
}

/** What in the current phase calls for a roll, in MegaMek's order. */
function reasons(
  session: ICombatLog,
  unit: IUnitGameState,
): readonly ICoolingFlawCheckedPayload['reason'][] {
  const { turn, phase } = session.currentState;
  const now = session.events.filter(
    (event) => event.turn === turn && event.phase === phase,
  );
  const happened = {
    damage: (unit.damageThisPhase ?? 0) >= 20,
    fall: now.some(
      (event) =>
        event.type === GameEventType.UnitFell &&
        (event.payload as IUnitFellPayload).unitId === unit.id,
    ),
    struck: now.some(
      (event) =>
        event.type === GameEventType.PhysicalAttackDeclared &&
        (event.payload as IPhysicalAttackDeclaredPayload).targetId === unit.id,
    ),
  };
  return (['damage', 'fall', 'struck'] as const).filter((key) => happened[key]);
}

/**
 * The end of a phase: each quirked 'Mech still whole rolls 2d6 for each cause
 * the phase gave it, until a 10 or more breaks the system. Only such a 'Mech
 * draws dice.
 */
export function checkFlawedCooling<Log extends ICombatLog>(
  session: Log,
  diceRoller: DiceRoller,
): Log {
  let current = session;
  for (const unit of Object.values(session.currentState.units)) {
    if (
      unit.destroyed ||
      unit.combatState !== undefined ||
      unit.coolingFlawActive ||
      !hasQuirk(unit.unitQuirks ?? [], UNIT_QUIRK_IDS.FLAWED_COOLING)
    )
      continue;
    for (const reason of reasons(session, unit)) {
      const roll = diceRoller().total;
      const active = roll >= 10;
      current = appendEvent(current, {
        ...createEventBase(
          current.id,
          current.events.length,
          GameEventType.CoolingFlawChecked,
          current.currentState.turn,
          current.currentState.phase,
          unit.id,
        ),
        payload: { unitId: unit.id, reason, roll, active },
      });
      if (active) break;
    }
  }
  return current;
}

/**
 * The rolls the ending phase calls for: on a searchlight a hit reached, then on
 * a flawed cooling system.
 */
export function checkFaultsAtPhaseEnd<Log extends ICombatLog>(
  session: Log,
  diceRoller: DiceRoller,
): Log {
  return checkFlawedCooling(checkSearchlights(session, diceRoller), diceRoller);
}

export function applyCoolingFlawChecked(
  state: IGameState,
  { unitId, active }: ICoolingFlawCheckedPayload,
): IGameState {
  const unit = state.units[unitId];
  if (!unit || !active) return state;
  return {
    ...state,
    units: { ...state.units, [unitId]: { ...unit, coolingFlawActive: true } },
  };
}
