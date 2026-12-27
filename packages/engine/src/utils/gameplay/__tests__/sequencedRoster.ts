import {
  GameSide,
  WeaponCategory,
  type IGameUnit,
  type IWeaponAttack,
} from '@/types/gameplay';

/** The one melee order of these suites: a finished move of 3 hexes. */
export const MELEE_CONTEXT = {
  attackerTonnage: 50,
  pilotingSkill: 5,
  targetMovementComplete: true,
  hexesMoved: 3,
};

/** The seeded elimination battle of these suites. */
export function sequencedConfig(mapRadius: number) {
  return {
    mapRadius,
    turnLimit: 10,
    optionalRules: [],
    victoryConditions: ['elimination'],
    seed: 12,
  };
}

export function mediumLaser(weaponId: string): IWeaponAttack {
  return {
    weaponId,
    weaponName: 'Medium Laser',
    damage: 5,
    heat: 3,
    category: WeaponCategory.ENERGY,
    minRange: 0,
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
  };
}

export function turnUnit(
  id: string,
  overrides: Partial<IGameUnit> = {},
): IGameUnit {
  return {
    id,
    name: id,
    unitRef: id,
    pilotRef: id,
    side: id[0] === 'p' ? GameSide.Player : GameSide.Opponent,
    gunnery: 4,
    piloting: 5,
    tonnage: 50,
    armorByLocation: {
      head: 9,
      center_torso: 24,
      left_torso: 17,
      right_torso: 17,
      left_arm: 13,
      right_arm: 13,
      left_leg: 19,
      right_leg: 19,
    },
    structureByLocation: {
      head: 3,
      center_torso: 16,
      left_torso: 12,
      right_torso: 12,
      left_arm: 8,
      right_arm: 8,
      left_leg: 12,
      right_leg: 12,
    },
    ...overrides,
  };
}
