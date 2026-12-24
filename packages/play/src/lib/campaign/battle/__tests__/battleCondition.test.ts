import type { IAdaptedUnit } from '@/engine/types';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';
import type { CarriedCriticalHit } from '@/types/gameplay/CampaignCondition';

import { createInitialCombatState } from '@/types/campaign/UnitCombatState';

import { battleCondition, recordedCondition } from '../battleCondition';

const design = {
  id: 'player-1-atlas',
  armor: { center_torso: 20, left_arm: 10 },
  structure: { center_torso: 12, left_arm: 6 },
  ammoConstruction: [
    {
      binId: 'bin',
      weaponType: 'AC/20',
      location: 'left_arm',
      maxRounds: 5,
      damagePerRound: 20,
      isExplosive: true,
    },
  ],
} as unknown as IAdaptedUnit;

const engineHit: CarriedCriticalHit = {
  location: 'center_torso',
  slotIndex: 0,
  componentType: 'engine',
  componentName: 'Engine',
  effect: 'Engine hit',
  destroyed: true,
};

function record(changes: Partial<IUnitCombatState> = {}): IUnitCombatState {
  return {
    ...createInitialCombatState({
      unitId: 'roster-1',
      armorPerLocation: { center_torso: 7, left_arm: 0 },
      structurePerLocation: { center_torso: 12, left_arm: 0 },
      ammoPerBin: { bin: 2 },
    }),
    ...changes,
  };
}

const start = (
  state: IUnitCombatState | undefined,
  pilotWounds = 0,
): ReturnType<typeof battleCondition> =>
  battleCondition(design, { name: 'Atlas', state, pilotWounds });

it('starts a unit without a record whole', () => {
  expect(start(undefined)).toEqual({
    pilotWounds: 0,
    heat: 0,
    armor: design.armor,
    structure: design.structure,
    ammo: { bin: 5 },
  });
});

it('starts a damaged unit with what its record holds', () => {
  const state = record({
    destroyedLocations: ['left_arm'],
    destroyedComponents: [
      {
        location: 'center_torso',
        slot: 0,
        componentType: 'engine',
        name: 'Engine',
        destroyedAt: 'match-1',
        hits: [engineHit],
      },
    ],
  });
  expect(start(state, 2)).toEqual({
    pilotWounds: 2,
    heat: 0,
    armor: { center_torso: 7, left_arm: 0 },
    structure: { center_torso: 12, left_arm: 0 },
    ammo: { bin: 2 },
    destroyedLocations: ['left_arm'],
    criticalHits: [engineHit],
  });
});

it('fits a record to the design it is read with', () => {
  const state = record({
    currentArmorPerLocation: { center_torso: 99, removed: 3 },
    currentStructurePerLocation: { center_torso: 12, left_arm: 6 },
  });
  expect(start(state).armor).toEqual({ center_torso: 20, left_arm: 10 });
});

it('leaves out parts an older record only names', () => {
  const state = record({
    currentStructurePerLocation: { center_torso: 12, left_arm: 6 },
    destroyedComponents: [
      {
        location: 'unknown',
        slot: -1,
        componentType: 'unknown',
        name: 'Medium Laser',
        destroyedAt: 'match-1',
      },
    ],
  });
  expect(start(state)).not.toHaveProperty('criticalHits');
});

it.each([
  ['no longer combat ready', record({ combatReady: false }), 0],
  [
    'without a center torso',
    record({ currentStructurePerLocation: { center_torso: 0, left_arm: 6 } }),
    0,
  ],
  ['with a dead pilot', record(), 6],
])('refuses a unit %s', (_reason, state, wounds) => {
  expect(() => start(state, wounds)).toThrow(/cannot deploy/);
});

it('still reads the record a fought battle opened with when the unit may no longer go out', () => {
  const state = record({
    currentStructurePerLocation: { center_torso: 0, left_arm: 6 },
  });
  expect(recordedCondition(design, { state, pilotWounds: 0 })).toMatchObject({
    armor: { center_torso: 7, left_arm: 0 },
    structure: { center_torso: 0, left_arm: 6 },
  });
});
