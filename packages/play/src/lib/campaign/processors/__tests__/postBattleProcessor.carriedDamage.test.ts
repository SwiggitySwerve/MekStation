/**
 * What a battle leaves on a unit that entered it damaged.
 * @spec openspec/specs/campaign-unit-combat-state/spec.md
 */
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';
import type { IUnitCombatDelta } from '@/types/combat/CombatOutcome';
import type { CarriedCriticalHit } from '@/types/gameplay/CampaignCondition';

import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import {
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay';

import { applyUnitDelta } from '../postBattleProcessor.helpers';

const NOW = '3025-01-05T00:00:00.000Z';
const maxState = {
  unitId: 'roster-1',
  maxArmorPerLocation: { center_torso: 20, left_torso: 15 },
  maxStructurePerLocation: { center_torso: 12, left_torso: 8 },
  maxAmmoPerBin: { bin: 10 },
};
const opening = {
  pilotWounds: 0,
  heat: 0,
  armor: { center_torso: 14, left_torso: 15 },
  structure: { center_torso: 12, left_torso: 5 },
  ammo: { bin: 6 },
};
const recorded: IUnitCombatState = createInitialCombatState({
  unitId: 'roster-1',
  armorPerLocation: opening.armor,
  structurePerLocation: opening.structure,
  ammoPerBin: opening.ammo,
});

function delta(changes: Partial<IUnitCombatDelta> = {}): IUnitCombatDelta {
  return {
    unitId: 'roster-1',
    side: GameSide.Player,
    destroyed: false,
    finalStatus: UnitFinalStatus.Damaged,
    armorRemaining: opening.armor,
    internalsRemaining: opening.structure,
    destroyedLocations: [],
    destroyedComponents: [],
    heatEnd: 0,
    ammoRemaining: opening.ammo,
    openingCondition: opening,
    pilotState: {
      conscious: true,
      wounds: 0,
      killed: false,
      finalStatus: PilotFinalStatus.Active,
    },
    ...changes,
  };
}

const apply = (
  state: IUnitCombatState | undefined,
  change: IUnitCombatDelta,
  matchId = 'match-2',
) => applyUnitDelta(state, change, matchId, NOW, false, undefined, maxState);

const hit = (slotIndex: number, weaponId?: string): CarriedCriticalHit => ({
  location: 'center_torso',
  slotIndex,
  componentType: weaponId ? 'weapon' : 'engine',
  componentName: weaponId ? 'Medium Laser' : 'Engine',
  effect: 'hit',
  destroyed: true,
  ...(weaponId && { weaponId }),
});

it('keeps earlier damage when the battle adds none', () => {
  expect(apply(recorded, delta())).toEqual({
    ...recorded,
    lastCombatOutcomeId: 'match-2',
    lastUpdated: NOW,
  });
});

it('takes only this battle’s loss off the record', () => {
  const next = apply(
    recorded,
    delta({
      armorRemaining: { center_torso: 10, left_torso: 15 },
      ammoRemaining: { bin: 1 },
    }),
  );
  expect(next.currentArmorPerLocation).toEqual({
    center_torso: 10,
    left_torso: 15,
  });
  expect(next.ammoRemaining).toEqual({ bin: 1 });
});

it('keeps a repair made while the battle ran', () => {
  const repaired = {
    ...recorded,
    currentArmorPerLocation: { center_torso: 20, left_torso: 15 },
  };
  const next = apply(
    repaired,
    delta({ armorRemaining: { center_torso: 10, left_torso: 15 } }),
  );
  expect(next.currentArmorPerLocation.center_torso).toBe(16);
});

it('measures a battle from before recorded openings against a whole unit', () => {
  const next = apply(
    recorded,
    delta({
      openingCondition: undefined,
      armorRemaining: { center_torso: 17, left_torso: 15 },
      internalsRemaining: maxState.maxStructurePerLocation,
      ammoRemaining: { bin: 10 },
    }),
  );
  expect(next.currentArmorPerLocation.center_torso).toBe(11);
  expect(next.currentStructurePerLocation).toEqual(opening.structure);
  expect(next.ammoRemaining).toEqual({ bin: 6 });
});

it('never goes below zero or brings a written-off unit back', () => {
  const next = apply(
    { ...recorded, combatReady: false },
    delta({
      openingCondition: undefined,
      armorRemaining: { center_torso: 0, left_torso: 15 },
    }),
  );
  expect(next.currentArmorPerLocation.center_torso).toBe(0);
  expect(next.combatReady).toBe(false);
});

it('records one damaged part for each engine or weapon, however often it is hit', () => {
  const first = apply(
    recorded,
    delta({ criticalHits: [hit(0), hit(8, 'laser-1')] }),
    'match-1',
  );
  const second = apply(
    first,
    delta({
      openingCondition: {
        ...opening,
        criticalHits: [hit(0), hit(8, 'laser-1')],
      },
      criticalHits: [hit(1), hit(9, 'laser-2')],
      destroyedComponents: ['Medium Laser'],
    }),
  );
  expect(
    second.destroyedComponents.map(({ name, destroyedAt, hits }) => [
      name,
      destroyedAt,
      hits?.map(({ slotIndex }) => slotIndex),
    ]),
  ).toEqual([
    ['Engine', 'match-1', [0, 1]],
    ['Medium Laser', 'match-1', [8]],
    ['Medium Laser', 'match-2', [9]],
  ]);
});

it.each(['left_torso', 'center_torso'])(
  'keeps one structure value for %s, not the battle’s rear copy',
  (front) => {
    const next = apply(
      undefined,
      delta({
        internalsRemaining: {
          ...opening.structure,
          [`${front}_rear`]: opening.structure[front as 'left_torso'],
        },
        destroyedLocations: [`${front}_rear`],
      }),
    );
    expect(next.currentStructurePerLocation).toEqual(opening.structure);
    expect(next.destroyedLocations).toEqual([front]);
  },
);
