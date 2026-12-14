/**
 * Single pure typed projection from editable aerospace store state to the
 * aerospace BV dispatcher (`aerospaceBVUnitFromState` -> `calculateBattleValueForUnit`).
 *
 * Pinned MegaMek (`48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/common/units/Aero.java:106-109`:
 *   `COCKPIT_STANDARD = 0`, `COCKPIT_SMALL = 1`,
 *   `COCKPIT_COMMAND_CONSOLE = 2`, `COCKPIT_PRIMITIVE = 3`.
 * - `megamek/src/megamek/common/battleValue/AeroBVCalculator.java:162-181`:
 *   applies the `0.95` cockpit modifier for `COCKPIT_SMALL` and
 *   `COCKPIT_COMMAND_CONSOLE` to `baseBV` after `BVCalculator.java:1159-1166`.
 * - `megamek/src/megamek/common/battleValue/BVCalculator.java:161-168,1252-1284`:
 *   rounds `baseBV` before applying the pilot skill multiplier.
 */

import type { IAerospaceBVBreakdown } from './aerospaceBVTypes';

import {
  calculateBattleValueForUnit,
  type IUnitBVOptions,
} from '../battleValueCalculations';
import { aerospaceBVUnitFromState } from './aerospaceBVUnitAdapter';

export type AerospaceBVStateInput = Parameters<
  typeof aerospaceBVUnitFromState
>[0];

/**
 * Exhaustive key map for projecting editor aerospace state into BV dispatch.
 * Driven by a single `satisfies` check so call sites cannot drift independently.
 */
export const AEROSPACE_BV_STATE_FIELDS = {
  unitType: true,
  isFixedWingSupport: true,
  barRating: true,
  techBase: true,
  year: true,
  tonnage: true,
  structuralIntegrity: true,
  safeThrust: true,
  maxThrust: true,
  heatSinks: true,
  doubleHeatSinks: true,
  armorType: true,
  armorAllocation: true,
  armorTypeByArc: true,
  cockpitType: true,
  equipment: true,
} as const satisfies Record<keyof AerospaceBVStateInput, true>;

/**
 * Pick every aerospace BV input field from editor state, preserving exact
 * field types and omitting absent optional keys.
 */
export function selectAerospaceBVInput<S extends AerospaceBVStateInput>(
  source: S,
): Pick<S, Extract<keyof S, keyof AerospaceBVStateInput>> {
  const selected: Record<string, unknown> = {};
  for (const key of Object.keys(AEROSPACE_BV_STATE_FIELDS)) {
    const value = (source as Record<string, unknown>)[key];
    if (value !== undefined) selected[key] = value;
  }
  return selected as Pick<S, Extract<keyof S, keyof AerospaceBVStateInput>>;
}

/**
 * Compute live aerospace BV breakdown from editable state via the single
 * shared selector and canonical dispatcher. Optional `options` forward pilot
 * gunnery/piloting multipliers applied after base/cockpit BV rounding.
 */
export function computeAerospaceBVFromState(
  state: AerospaceBVStateInput,
  options?: IUnitBVOptions,
): IAerospaceBVBreakdown {
  const result = calculateBattleValueForUnit(
    aerospaceBVUnitFromState(selectAerospaceBVInput(state)),
    options,
  );
  if (!result || result.kind !== 'aerospace') {
    throw new TypeError('Expected aerospace BV');
  }
  return result.breakdown;
}
