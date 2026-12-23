/** @spec openspec/specs/campaign-unit-combat-state/spec.md */
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';

import { soloUnitCondition } from '../soloUnitCondition';

function saved(structure: Record<string, number>) {
  return Object.freeze({
    ...createInitialCombatState({
      unitId: 'alpha',
      armorPerLocation: { left_torso: 12, left_torso_rear: 2 },
      structurePerLocation: structure,
      ammoPerBin: { a: 3 },
    }),
    currentStructurePerLocation: Object.freeze(structure),
    heatEnd: 5,
    lastCombatOutcomeId: 'match-1',
    lastUpdated: '3025-01-01',
  });
}

it.each(['left_torso', 'right_torso', 'center_torso'])(
  'persists one %s structure value without changing armor or combat evidence',
  (front) => {
    const rear = front + '_rear';
    const state = saved({ [front]: 0, [rear]: 0, head: 3 });
    const before = JSON.parse(JSON.stringify(state));
    const next = soloUnitCondition(state, { [front]: 12, head: 3 });
    expect(next).toEqual({
      ...before,
      currentStructurePerLocation: { [front]: 0, head: 3 },
    });
    expect(state).toEqual(before);
    expect(soloUnitCondition(next, { [front]: 12, head: 3 })).toBe(next);
  },
);
it.each([
  [
    'conflicting values',
    { left_torso: 5, left_torso_rear: 3 },
    { left_torso: 7 },
  ],
  ['missing front', { left_torso_rear: 5 }, { left_torso: 7 }],
  [
    'native rear',
    { left_torso: 5, left_torso_rear: 5 },
    { left_torso: 7, left_torso_rear: 7 },
  ],
  ['unknown location', { bay: 5, bay_rear: 5 }, { bay: 7 }],
  ['unverified front', { left_torso: 5, left_torso_rear: 5 }, { head: 3 }],
] as const)('does not discard evidence for %s', (_reason, current, max) => {
  const state = saved(current);
  expect(soloUnitCondition(state, max)).toBe(state);
});
it('keeps other structure entries when projecting a known mirror', () => {
  const state = saved({
    left_torso: 5,
    left_torso_rear: 5,
    right_torso: 3,
    right_torso_rear: 1,
    unknown: 19,
  });
  expect(
    soloUnitCondition(state, { left_torso: 7, right_torso: 4 })
      .currentStructurePerLocation,
  ).toEqual({
    left_torso: 5,
    right_torso: 3,
    right_torso_rear: 1,
    unknown: 19,
  });
});
