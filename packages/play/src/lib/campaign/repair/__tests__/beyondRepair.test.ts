/**
 * A unit a battle destroyed is repaired while its frame holds and the company
 * kept the field. Rules: repair/RULES.md.
 */
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';
import type { IUnitCombatDelta } from '@/types/combat/CombatOutcome';

import { deriveRosterReadiness } from '@/types/campaign/RosterUnitProjection';
import { UnitFinalStatus } from '@/types/combat/CombatOutcome';

import { unitDelta } from '../../processors/__tests__/planBattleOutcome.scenarios';
import { applyUnitDelta } from '../../processors/postBattleProcessor.helpers';
import { buildTicketsFromUnitState } from '../repairQueueBuilder';
import { applyCompletedRepair } from '../repairTicketLifecycle';

const NOW = '3025-01-05T00:00:00.000Z';

const mekMax = {
  unitId: 'unit-1',
  maxArmorPerLocation: { head: 9, center_torso: 20, left_arm: 10 },
  maxStructurePerLocation: { head: 3, center_torso: 16, left_arm: 8 },
  maxAmmoPerBin: {},
};
const tankMax = {
  unitId: 'unit-1',
  maxArmorPerLocation: { Front: 20, Left: 16, Turret: 16 },
  maxStructurePerLocation: { Front: 4, Left: 4, Turret: 4 },
  maxAmmoPerBin: {},
};

function destroyed(
  max: typeof mekMax | typeof tankMax,
  overrides: Partial<IUnitCombatDelta> = {},
): IUnitCombatState {
  return applyUnitDelta(
    undefined,
    unitDelta('unit-1', {
      destroyed: true,
      finalStatus: UnitFinalStatus.Destroyed,
      armorRemaining: { ...max.maxArmorPerLocation },
      internalsRemaining: { ...max.maxStructurePerLocation },
      ammoRemaining: {},
      heatEnd: 0,
      ...overrides,
    }),
    'match-1',
    NOW,
    false,
    undefined,
    max,
  );
}

const tickets = (state: IUnitCombatState, max: IUnitMaxState = mekMax) =>
  buildTicketsFromUnitState({
    state,
    maxState: max,
    matchId: 'match-1',
    createdAt: NOW,
  });

/** Three engine hits, an arm blown off and the center torso gutted. */
const wreck = () =>
  destroyed(mekMax, {
    internalsRemaining: { head: 3, center_torso: 2, left_arm: 0 },
    destroyedLocations: ['left_arm'],
    destroyedComponents: ['Engine'],
  });

it('repairs a destroyed Mech that keeps its center torso', () => {
  let state = wreck();
  expect(deriveRosterReadiness(state, mekMax)).toBe('Destroyed');
  const work = tickets(state);
  expect(work.map(({ kind }) => kind).sort()).toEqual([
    'component',
    'structure',
    'structure',
  ]);

  // The center torso alone does not bring back a broken engine and arm.
  const centerFirst = [...work].sort((a) =>
    a.location === 'center_torso' ? -1 : 1,
  );
  for (const [index, ticket] of centerFirst.entries()) {
    state = applyCompletedRepair(state, ticket, mekMax, NOW);
    const last = index === centerFirst.length - 1;
    expect(state.combatReady).toBe(last);
  }
  expect(deriveRosterReadiness(state, mekMax)).toBe('Ready');
  expect(state).not.toHaveProperty('wreckRecovered');
});

it('leaves a Mech that only lost its pilot fit to deploy', () => {
  const state = destroyed(mekMax);
  expect(state.combatReady).toBe(true);
  expect(deriveRosterReadiness(state, mekMax)).toBe('Ready');
});

it('gives no repair to a Mech without a center torso', () => {
  const state = destroyed(mekMax, {
    internalsRemaining: { head: 3, center_torso: 0, left_arm: 8 },
    destroyedLocations: ['center_torso'],
  });
  expect(tickets(state)).toEqual([]);
});

it('keeps a wreck from an older save lost', () => {
  const { wreckRecovered: _, ...saved } = wreck() as IUnitCombatState & {
    wreckRecovered?: boolean;
  };
  expect(tickets(saved)).toEqual([]);
});

it('repairs a vehicle that lost its turret', () => {
  const state = destroyed(tankMax, {
    internalsRemaining: { Front: 4, Left: 4, Turret: 0 },
    destroyedLocations: ['Turret'],
  });
  expect(tickets(state, tankMax)).toHaveLength(1);
});

it('gives no repair to a vehicle that lost a side', () => {
  const state = destroyed(tankMax, {
    internalsRemaining: { Front: 4, Left: 0, Turret: 4 },
    destroyedLocations: ['Left'],
  });
  expect(tickets(state, tankMax)).toEqual([]);
});
