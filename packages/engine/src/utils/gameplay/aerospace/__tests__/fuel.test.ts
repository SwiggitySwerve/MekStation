/** What a flight burns, by thrust, engine and quirk. */
import type { IUnitGameState } from '@/types/gameplay';

import { fuelFor } from '../fuel';
import { createAerospaceCombatState } from '../state';

/** An aircraft of safe thrust 5, 8 at most. */
const aircraft = (
  fuelRate: 1 | 0.5 | undefined,
  fuelPoints = 40,
  unitQuirks: string[] = [],
): Pick<IUnitGameState, 'combatState' | 'unitQuirks'> => ({
  unitQuirks,
  combatState: {
    kind: 'aero',
    state: {
      ...createAerospaceCombatState({
        maxSI: 5,
        armorByArc: { nose: 5, leftWing: 5, rightWing: 5, aft: 5 },
        heatSinks: 10,
        fuelPoints,
        safeThrust: 5,
        maxThrust: 8,
      }),
      ...(fuelRate && { fuelRate }),
    },
  },
});

it.each([
  ['a fighter within safe thrust', 1, 5, [], 5],
  ['a fighter 2 above it', 1, 7, [], 9],
  ['a combustion engine within safe thrust', 0.5, 5, [], 2],
  ['a combustion engine 2 above it', 0.5, 7, [], 4],
  ['a Gas Hog within safe thrust', 1, 5, ['gas_hog'], 5],
  ['a Gas Hog 2 above it', 1, 7, ['gas_hog'], 18],
] as const)('burns for %s', (_, rate, thrust, quirks, fuel) => {
  expect(fuelFor(aircraft(rate, 40, [...quirks]), thrust)).toEqual({ fuel });
});

it('refuses thrust the tank does not hold', () => {
  expect(fuelFor(aircraft(1, 9), 7)?.refusal).toBeUndefined();
  expect(fuelFor(aircraft(1, 8), 7)?.refusal).toBe('It needs 9 fuel and has 8');
});

it('is free without the rule', () => {
  expect(fuelFor(aircraft(undefined, 0), 7)).toBeUndefined();
});
