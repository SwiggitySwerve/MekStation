/**
 * Fuel as an optional rule, off by default (GameOptions.java:299, MegaMek
 * 48fcb2f64). An aircraft that is out of fuel can only glide: it holds what
 * velocity it has left until it stalls.
 */
import type { IGameUnit, IUnitGameState } from '@/types/gameplay';

import { hasQuirk, UNIT_QUIRK_IDS } from '../quirkModifiers/catalog';
import { FUEL_CONSUMPTION } from './fuelId';
import { effectiveSafeThrust } from './state';

/** Turns at full safe thrust a computer pilot keeps for the way home. */
const RESERVE_TURNS = 2;

/** The unit at the start of a battle whose rules make it burn fuel. */
export function withBattleFuel(
  state: IUnitGameState,
  { aerospaceInit }: Pick<IGameUnit, 'aerospaceInit'>,
  optionalRules: readonly string[] | undefined,
): IUnitGameState {
  const { combatState } = state;
  if (
    combatState?.kind !== 'aero' ||
    !optionalRules?.includes(FUEL_CONSUMPTION)
  )
    return state;
  const fuelRate = aerospaceInit?.fuelRate ?? 1;
  if (fuelRate === 0) return state;
  return {
    ...state,
    combatState: { kind: 'aero', state: { ...combatState.state, fuelRate } },
  };
}

type Burner = Pick<IUnitGameState, 'combatState' | 'unitQuirks'>;

/**
 * The fuel `thrust` burns, or why there is too little. Safe thrust costs 1
 * each and thrust above it 2 (IAero.java:981-990); a conventional fighter
 * without a fusion engine burns half of both, though it must hold the whole
 * (ConvFighter.java:99-113, MoveStep.java:1842-1849). A Gas Hog above safe
 * thrust burns double (MovePathHandler.java:1341-1348). Undefined where fuel
 * does not count.
 */
export function fuelFor(
  unit: Burner,
  thrust: number,
): { readonly fuel: number; readonly refusal?: string } | undefined {
  if (unit.combatState?.kind !== 'aero') return undefined;
  const { state } = unit.combatState;
  if (state.fuelRate === undefined) return undefined;
  const over = Math.max(0, thrust - effectiveSafeThrust(state));
  const needed = thrust + over;
  const burnt =
    state.fuelRate === 1 ? needed : Math.floor((thrust - over) / 2) + over;
  const hog =
    over > 0 && hasQuirk(unit.unitQuirks ?? [], UNIT_QUIRK_IDS.GAS_HOG);
  return {
    fuel: burnt * (hog ? 2 : 1),
    ...(needed > state.fuelRemaining
      ? { refusal: `It needs ${needed} fuel and has ${state.fuelRemaining}` }
      : {}),
  };
}

/** Whether a computer pilot should turn for home (MekStation's own choice). */
export function fuelIsLow({ combatState }: Burner): boolean {
  if (combatState?.kind !== 'aero') return false;
  const { state } = combatState;
  return (
    state.fuelRate !== undefined &&
    state.fuelRemaining < RESERVE_TURNS * state.baseSafeThrust
  );
}
