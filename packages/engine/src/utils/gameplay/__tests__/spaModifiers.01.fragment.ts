import { MovementType, RangeBracket } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import {
  calculateWeaponSpecialistModifier,
  calculateGunnerySpecialistModifier,
  calculateBloodStalkerModifier,
  calculateRangeMasterModifier,
  calculateSniperModifier,
  calculateMultiTaskerModifier,
  calculateJumpingJackModifier,
  calculateDodgeManeuverModifier,
  calculateTerrainMasterDefensiveToHitModifier,
  calculateShakyStickModifier,
} from '../spaModifiers';

describe('spaModifiers', () => {
  describe('Weapon Specialist', () => {
    it.each<[string, string[], string | undefined, object | null]>([
      [
        'returns -2 when firing designated weapon type',
        ['weapon-specialist'],
        'Medium Laser',
        { value: -2, source: 'spa' },
      ],
      [
        'returns null for non-designated weapon type',
        ['weapon-specialist'],
        'AC/10',
        null,
      ],
      [
        'returns null when pilot lacks the ability',
        ['sniper'],
        'Medium Laser',
        null,
      ],
      [
        'matches weapon types case-insensitively',
        ['weapon-specialist'],
        'medium laser',
        { value: -2 },
      ],
      [
        'returns null when weapon type is missing',
        ['weapon-specialist'],
        undefined,
        null,
      ],
    ])('%s', (_label, abilities, weapon, expected) => {
      const result = calculateWeaponSpecialistModifier(
        abilities,
        weapon,
        'Medium Laser',
      );
      if (expected === null) expect(result).toBeNull();
      else expect(result).toMatchObject(expected);
    });
  });

  describe('Gunnery Specialist', () => {
    it.each<[string, string[], 'energy' | 'ballistic', object | null]>([
      [
        'returns -1 for designated weapon category',
        ['gunnery-specialist'],
        'energy',
        { value: -1 },
      ],
      [
        'returns +1 for non-designated weapon category',
        ['gunnery-specialist'],
        'ballistic',
        { value: 1 },
      ],
      ['returns null without the ability', [], 'energy', null],
    ])('%s', (_label, abilities, category, expected) => {
      const result = calculateGunnerySpecialistModifier(
        abilities,
        category,
        'energy',
      );
      if (expected === null) expect(result).toBeNull();
      else expect(result).toMatchObject(expected);
    });
  });

  describe('Blood Stalker', () => {
    it.each<[string, string[], string, object | null]>([
      [
        'returns -1 against designated target',
        ['blood-stalker'],
        'target-1',
        { value: -1 },
      ],
      [
        'returns +2 against non-designated target',
        ['blood-stalker'],
        'target-2',
        { value: 2 },
      ],
      ['returns null without the ability', [], 'target-1', null],
    ])('%s', (_label, abilities, target, expected) => {
      const result = calculateBloodStalkerModifier(
        abilities,
        target,
        'target-1',
      );
      if (expected === null) expect(result).toBeNull();
      else expect(result).toMatchObject(expected);
    });
  });

  describe('Range Master', () => {
    it('zeroes range modifier at designated bracket', () => {
      const result = calculateRangeMasterModifier(
        ['range-master'],
        RangeBracket.Medium,
        RangeBracket.Medium,
        2,
      );
      expect(result).not.toBeNull();
      expect(result!.value).toBe(-2);
    });

    it('returns null at non-designated bracket', () => {
      const result = calculateRangeMasterModifier(
        ['range-master'],
        RangeBracket.Long,
        RangeBracket.Medium,
        4,
      );
      expect(result).toBeNull();
    });

    it('returns null when range modifier is 0 or negative', () => {
      const result = calculateRangeMasterModifier(
        ['range-master'],
        RangeBracket.Short,
        RangeBracket.Short,
        0,
      );
      expect(result).toBeNull();
    });
  });

  describe('Sniper', () => {
    it('halves long range modifier (+4 → +2)', () => {
      const result = calculateSniperModifier(['sniper'], 4);
      expect(result).not.toBeNull();
      expect(result!.value).toBe(-2);
    });

    it('halves medium range modifier (+2 → +1)', () => {
      const result = calculateSniperModifier(['sniper'], 2);
      expect(result).not.toBeNull();
      expect(result!.value).toBe(-1);
    });

    it('returns null when range modifier is 0', () => {
      const result = calculateSniperModifier(['sniper'], 0);
      expect(result).toBeNull();
    });

    it('rounds down odd modifiers (+3 → halved to +1, reduction = -1)', () => {
      const result = calculateSniperModifier(['sniper'], 3);
      expect(result).not.toBeNull();
      expect(result!.value).toBe(-1);
    });
  });

  describe('Multi-Tasker', () => {
    it('returns -1 for secondary targets', () => {
      const result = calculateMultiTaskerModifier(['multi-tasker'], true);
      expect(result).not.toBeNull();
      expect(result!.value).toBe(-1);
    });

    it('returns null for primary targets', () => {
      const result = calculateMultiTaskerModifier(['multi-tasker'], false);
      expect(result).toBeNull();
    });
  });

  describe('Jumping Jack', () => {
    it.each<[string, string[], MovementType, object | null]>([
      [
        'returns -2 modifier when jumping',
        ['jumping-jack'],
        MovementType.Jump,
        { value: -2 },
      ],
      [
        'returns null when not jumping',
        ['jumping-jack'],
        MovementType.Walk,
        null,
      ],
      ['returns null without the ability', [], MovementType.Jump, null],
      [
        'returns -1 for Hopping Jack when jumping',
        ['hopping-jack'],
        MovementType.Jump,
        { name: 'Hopping Jack', value: -1 },
      ],
    ])('%s', (_label, abilities, movement, expected) => {
      const result = calculateJumpingJackModifier(abilities, movement);
      if (expected === null) expect(result).toBeNull();
      else expect(result).toMatchObject(expected);
    });
  });

  describe('Dodge Maneuver', () => {
    it('returns +2 when target is dodging', () => {
      const result = calculateDodgeManeuverModifier(['dodge-maneuver'], true);
      expect(result).not.toBeNull();
      expect(result!.value).toBe(2);
    });

    it('returns null when target is not dodging', () => {
      const result = calculateDodgeManeuverModifier(['dodge-maneuver'], false);
      expect(result).toBeNull();
    });
  });

  describe('Terrain Master defensive to-hit variants', () => {
    it.each<[string, string, MovementType, TerrainType, object | null]>([
      [
        '+1 Forest Ranger',
        'terrain-master-forest-ranger',
        MovementType.Walk,
        TerrainType.LightWoods,
        { name: 'Forest Ranger', value: 1, source: 'spa' },
      ],
      [
        'no Forest Ranger after the wrong movement',
        'tm_forest_ranger',
        MovementType.Run,
        TerrainType.LightWoods,
        null,
      ],
      [
        'no Forest Ranger in the wrong terrain',
        'tm_forest_ranger',
        MovementType.Walk,
        TerrainType.Mud,
        null,
      ],
      [
        '+1 Swamp Beast',
        'terrain-master-swamp-beast',
        MovementType.Run,
        TerrainType.Swamp,
        { name: 'Swamp Beast', value: 1, source: 'spa' },
      ],
      [
        'no Swamp Beast after the wrong movement',
        'tm_swamp_beast',
        MovementType.Walk,
        TerrainType.Swamp,
        null,
      ],
      [
        'no Swamp Beast in the wrong terrain',
        'tm_swamp_beast',
        MovementType.Run,
        TerrainType.LightWoods,
        null,
      ],
    ])('%s', (_label, ability, movement, type, expected) => {
      const result = calculateTerrainMasterDefensiveToHitModifier(
        [ability],
        movement,
        [{ type, level: 1 }],
      );
      if (expected === null) expect(result).toBeNull();
      else expect(result).toMatchObject(expected);
    });
  });

  describe('Shaky Stick', () => {
    it('returns +1 only when an airborne target is attacked from the ground', () => {
      const result = calculateShakyStickModifier(['shaky_stick'], true, false);

      expect(result).not.toBeNull();
      expect(result!.name).toBe('Shaky Stick');
      expect(result!.value).toBe(1);
      expect(result!.source).toBe('spa');

      expect(
        calculateShakyStickModifier(['shaky_stick'], false, false),
      ).toBeNull();
      expect(
        calculateShakyStickModifier(['shaky_stick'], true, true),
      ).toBeNull();
      expect(calculateShakyStickModifier([], true, false)).toBeNull();
    });
  });
});
