/**
 * A Radical Heat Sink System's failure roll, and how its run of consecutive
 * turns winds down.
 */
import type {
  IRadicalHeatSinksCheckedPayload,
  IGameState,
  IUnitGameState,
} from '@/types/gameplay';

import {
  isRadicalHeatSinkSlot,
  radicalHeatSinksDamaged,
  radicalHeatSinkTarget,
} from '../radicalHeatSinks';

/** This turn's failure roll of a switched on system; none for any other unit. */
export function rollRadicalHeatSinks(
  unit: IUnitGameState,
  roll2d6: () => number,
): IRadicalHeatSinksCheckedPayload | undefined {
  if (!unit.radicalHeatSinksOn || radicalHeatSinksDamaged(unit))
    return undefined;
  const uses = (unit.radicalHeatSinkUses ?? 0) + 1;
  const targetNumber = radicalHeatSinkTarget(uses);
  const roll = roll2d6();
  return {
    unitId: unit.id,
    uses,
    targetNumber,
    roll,
    failed: roll < targetNumber,
  };
}

/** The unit after the turn's roll; a failure destroys one slot of the system. */
export function withRadicalHeatSinksChecked(
  unit: IUnitGameState,
  { uses, failed }: IRadicalHeatSinksCheckedPayload,
): IUnitGameState {
  let destroyed = false;
  const manifest =
    failed && unit.criticalSlotManifest
      ? Object.fromEntries(
          Object.entries(unit.criticalSlotManifest).map(
            ([location, entries]) => [
              location,
              entries.map((entry) => {
                if (destroyed || !isRadicalHeatSinkSlot(entry.componentName))
                  return entry;
                destroyed = true;
                return { ...entry, destroyed: true };
              }),
            ],
          ),
        )
      : unit.criticalSlotManifest;
  return {
    ...unit,
    radicalHeatSinkUses: uses,
    radicalHeatSinkUsed: true,
    ...(failed
      ? { radicalHeatSinksFailed: true, criticalSlotManifest: manifest }
      : {}),
  };
}

export function applyRadicalHeatSinksChecked(
  state: IGameState,
  payload: IRadicalHeatSinksCheckedPayload,
): IGameState {
  const unit = state.units[payload.unitId];
  if (!unit) return state;
  return {
    ...state,
    units: {
      ...state.units,
      [payload.unitId]: withRadicalHeatSinksChecked(unit, payload),
    },
  };
}

/**
 * The run as the next turn starts (Entity.java:8292-8310): a turn of use keeps
 * its count; a turn of rest takes 1 off, and 2 when it follows a turn of use.
 */
export function nextTurnRadicalHeatSinks(
  unit: IUnitGameState,
): Partial<IUnitGameState> {
  const switchedOff = {
    ...(unit.radicalHeatSinksOn === undefined
      ? {}
      : { radicalHeatSinksOn: false }),
    ...(unit.radicalHeatSinksDamagedInMovement === undefined
      ? {}
      : { radicalHeatSinksDamagedInMovement: undefined }),
  };
  if (unit.radicalHeatSinkUses === undefined) return switchedOff;
  if (unit.radicalHeatSinkUsed) {
    return {
      ...switchedOff,
      radicalHeatSinkUsed: false,
      radicalHeatSinkWentUp: true,
    };
  }
  return {
    ...switchedOff,
    radicalHeatSinkUses: Math.max(
      0,
      unit.radicalHeatSinkUses - (unit.radicalHeatSinkWentUp ? 2 : 1),
    ),
    radicalHeatSinkWentUp: false,
  };
}
