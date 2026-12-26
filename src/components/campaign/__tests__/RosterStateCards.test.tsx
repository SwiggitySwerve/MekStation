/**
 * The damage percentage is derived from current armor/structure against the
 * unit's `IUnitMaxState` companion, and is `null` when there are no maxima.
 */
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import { computeDamagePercent } from '../RosterStateCards';

const UNIT_ID = 'unit-atlas-1';

function combatState(
  armor: Record<string, number>,
  structure: Record<string, number>,
): IUnitCombatState {
  return {
    unitId: UNIT_ID,
    currentArmorPerLocation: armor,
    currentStructurePerLocation: structure,
    destroyedLocations: [],
    destroyedComponents: [],
    heatEnd: 0,
    ammoRemaining: {},
    combatReady: true,
    lastCombatOutcomeId: null,
    lastUpdated: null,
  };
}

/** 50 armor points + 18 structure points = 68 construction points. */
const maxState: IUnitMaxState = {
  unitId: UNIT_ID,
  maxArmorPerLocation: { center_torso: 30, left_torso: 20 },
  maxStructurePerLocation: { center_torso: 10, left_torso: 8 },
  maxAmmoPerBin: {},
};

describe('computeDamagePercent', () => {
  it('counts lost armor and structure points against the construction maxima', () => {
    // 37 armor + 4 structure points lost = 41 of 68 = 60%.
    const state = combatState(
      { center_torso: 5, left_torso: 8 },
      { center_torso: 6, left_torso: 8 },
    );
    expect(computeDamagePercent(state, maxState)).toBe(60);
  });

  it('counts a blown-off limb as lost although its points are kept', () => {
    const state = {
      ...combatState(
        maxState.maxArmorPerLocation,
        maxState.maxStructurePerLocation,
      ),
      destroyedLocations: ['left_torso'],
    };
    // 20 armor and 8 structure points of 68.
    expect(computeDamagePercent(state, maxState)).toBe(41);
  });

  it('is 0 with every point present and null with no positive maxima', () => {
    const whole = combatState(
      maxState.maxArmorPerLocation,
      maxState.maxStructurePerLocation,
    );
    expect(computeDamagePercent(whole, maxState)).toBe(0);
    expect(
      computeDamagePercent(whole, {
        ...maxState,
        maxArmorPerLocation: {},
        maxStructurePerLocation: {},
      }),
    ).toBeNull();
  });
});
