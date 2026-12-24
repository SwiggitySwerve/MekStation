/**
 * Hand-built platoon and squad facts in the engine's small-unit shape: a
 * platoon has the one location `platoon`, a squad has `trooper_N`.
 */
import type { IUnitGameState } from '@/types/gameplay';

import { createDemoSession } from '@/__fixtures__/gameplay';
import { InfantryArmorKit } from '@/types/unit/PersonnelInterfaces';
import { createBattleArmorCombatState } from '@/utils/gameplay/battlearmor/state';
import { createInfantryCombatState } from '@/utils/gameplay/infantry/state';

export const OWN = 'unit-player-1';

/** The demo state of one unit, turned into a platoon of 28 with some left. */
export function platoonState(surviving = 22): IUnitGameState {
  const combat = createInfantryCombatState({
    startingTroopers: 28,
    armorKit: InfantryArmorKit.NONE,
    hasAntiMechTraining: false,
    fieldGunCrew: 0,
    fieldGunAmmo: 0,
  });
  combat.survivingTroopers = surviving;
  return {
    ...createDemoSession().currentState.units[OWN],
    armor: { platoon: 0 },
    structure: { platoon: surviving },
    destroyedLocations: [],
    combatState: { kind: 'platoon', state: combat },
  };
}

/** A squad of four with 6 armor each: trooper 2 hurt, trooper 3 dead. */
export function squadState(): IUnitGameState {
  const fresh = createBattleArmorCombatState({
    unitId: OWN,
    squadSize: 4,
    armorPointsPerTrooper: 6,
  });
  const armorLeft = [6, 2, 0, 6];
  return {
    ...createDemoSession().currentState.units[OWN],
    armor: { trooper_1: 6, trooper_2: 2, trooper_3: 0, trooper_4: 6 },
    structure: { trooper_1: 1, trooper_2: 1, trooper_3: 0, trooper_4: 1 },
    destroyedLocations: ['trooper_3'],
    combatState: {
      kind: 'squad',
      state: {
        ...fresh,
        troopers: fresh.troopers.map((trooper, index) => ({
          ...trooper,
          armorRemaining: armorLeft[index],
          alive: index !== 2,
        })),
      },
    },
  };
}

export const SQUAD_MAX_ARMOR = {
  trooper_1: 6,
  trooper_2: 6,
  trooper_3: 6,
  trooper_4: 6,
};
