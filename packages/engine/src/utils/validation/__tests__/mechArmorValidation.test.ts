import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import {
  getBattleMechLocationStructurePoints,
  getMaxArmorForLocation,
  getMaxHeadArmor,
  getMaxTotalArmor,
  MAX_HEAD_ARMOR,
  SUPERHEAVY_MAX_HEAD_ARMOR,
} from '@/utils/construction/armorCalculations';
import { buildArmorByLocation } from '@/utils/validation/armorValidationUtils';
import {
  getBattleMechAvailableArmorPoints,
  resolveEffectiveBattleMechArmorType,
  validateBattleMechArmorLimits,
} from '@/utils/validation/mechArmorValidation';
import { ArmorMaximumRule } from '@/utils/validation/rules/StandardValidationRules.armor';

describe('BattleMech armor limits and validation owner', () => {
  describe('getMaxHeadArmor and getMaxArmorForLocation', () => {
    it('returns 9 for <= 100t and 12 for > 100t superheavy heads (TestMek.java:685-692)', () => {
      expect(MAX_HEAD_ARMOR).toBe(9);
      expect(SUPERHEAVY_MAX_HEAD_ARMOR).toBe(12);
      expect(getMaxHeadArmor(10)).toBe(9);
      expect(getMaxHeadArmor(100)).toBe(9);
      expect(getMaxHeadArmor(105)).toBe(12);
      expect(getMaxHeadArmor(200)).toBe(12);
      expect(getMaxArmorForLocation(100, 'head')).toBe(9);
      expect(getMaxArmorForLocation(105, 'head')).toBe(12);
      expect(getMaxArmorForLocation(150, MechLocation.HEAD)).toBe(12);
    });

    it('uses leg structure for Quad/QuadVee front legs even with arm keys (QuadMek.java:306-315)', () => {
      // 50t: arm IS = 8 (max 16), leg IS = 12 (max 24)
      expect(
        getBattleMechLocationStructurePoints(50, 'leftArm', {
          configuration: MechConfiguration.BIPED,
        }),
      ).toBe(8);
      expect(
        getBattleMechLocationStructurePoints(50, 'leftArm', {
          configuration: MechConfiguration.QUAD,
        }),
      ).toBe(12);
      expect(
        getMaxArmorForLocation(50, 'frontLeftLeg', {
          configuration: MechConfiguration.QUAD,
        }),
      ).toBe(24);
      expect(
        getMaxArmorForLocation(50, 'leftArm', {
          configuration: MechConfiguration.QUADVEE,
        }),
      ).toBe(24);
    });

    it('supports Tripod center leg and LAM biped locations (TripodMek.java:263-273, LandAirMek.java:72)', () => {
      // 50t Tripod: head 9, CT 32, LT 24, RT 24, LA 16, RA 16, LL 24, RL 24, CL 24 => 193
      expect(getMaxTotalArmor(50, MechConfiguration.TRIPOD)).toBe(193);
      expect(getMaxTotalArmor(50, MechConfiguration.LAM)).toBe(169);
      // 150t Superheavy Biped: head 12, CT 90, LT 64, RT 64, LA 50, RA 50, LL 64, RL 64 => 458
      expect(getMaxTotalArmor(150, MechConfiguration.BIPED)).toBe(458);
    });

    it('resolves FrankenMek donor tonnages per location while keeping chassis superheavy head rule', () => {
      const franken = {
        locationTonnage: {
          HEAD: 60,
          CENTER_TORSO: 60,
          LEFT_TORSO: 65,
          RIGHT_TORSO: 60,
          LEFT_ARM: 70,
          RIGHT_ARM: 60,
          LEFT_LEG: 60,
          RIGHT_LEG: 60,
        },
      };
      expect(
        getMaxArmorForLocation(60, 'leftArm', { frankenStructure: franken }),
      ).toBe(22);
      expect(
        getMaxArmorForLocation(60, 'leftTorso', { frankenStructure: franken }),
      ).toBe(30);
      expect(
        getMaxArmorForLocation(60, 'rightArm', { frankenStructure: franken }),
      ).toBe(20);
      expect(
        getMaxArmorForLocation(60, 'head', { frankenStructure: franken }),
      ).toBe(9);
    });

    it('reflects superheavy head=12 and FrankenMek donor maxes in buildArmorByLocation', () => {
      const superheavy = buildArmorByLocation(
        { [MechLocation.HEAD]: 12 },
        150,
        MechConfiguration.BIPED,
      );
      expect(superheavy.head.max).toBe(12);

      const franken = buildArmorByLocation(
        { [MechLocation.LEFT_ARM]: 22 },
        60,
        MechConfiguration.BIPED,
        { locationTonnage: { LEFT_ARM: 70 } },
      );
      expect(franken.leftArm.max).toBe(22);
    });
  });

  describe('resolveEffectiveBattleMechArmorType and available armor points', () => {
    it('resolves native-only armor types from sourceArmorType without inventing defaults', () => {
      expect(
        resolveEffectiveBattleMechArmorType(
          ArmorTypeEnum.STANDARD,
          'PRIMITIVE',
        ),
      ).toEqual({
        armorType: ArmorTypeEnum.PRIMITIVE,
        isPatchwork: false,
      });
      expect(
        getBattleMechAvailableArmorPoints(10, ArmorTypeEnum.PRIMITIVE),
      ).toBe(107); // floor(10 * 10.72)

      expect(
        resolveEffectiveBattleMechArmorType(
          ArmorTypeEnum.STANDARD,
          'PATCHWORK',
        ),
      ).toEqual({
        isPatchwork: true,
      });

      // Unknown or missing armor type must not invent STANDARD
      expect(resolveEffectiveBattleMechArmorType(undefined, undefined)).toEqual(
        {
          isPatchwork: false,
        },
      );
      expect(
        resolveEffectiveBattleMechArmorType('NON_EXISTENT_ARMOR', undefined),
      ).toEqual({
        armorType: undefined,
        isPatchwork: false,
      });
      expect(
        getBattleMechAvailableArmorPoints(10, ArmorTypeEnum.PATCHWORK),
      ).toBeUndefined();
      expect(
        getBattleMechAvailableArmorPoints(-1, ArmorTypeEnum.STANDARD),
      ).toBeUndefined();
    });
  });

  describe('validateBattleMechArmorLimits and ArmorMaximumRule', () => {
    it('flags native-only armor over-allocation (Primitive 10.72 pts/t) and skips missing inputs', () => {
      // 10t Primitive = 107 pts available
      expect(
        validateBattleMechArmorLimits({
          tonnage: 50,
          totalArmorPoints: 107,
          armorTonnage: 10,
          armorType: ArmorTypeEnum.STANDARD,
          sourceArmorType: 'PRIMITIVE',
        }),
      ).toEqual([]);

      const over = validateBattleMechArmorLimits({
        tonnage: 50,
        totalArmorPoints: 108,
        armorTonnage: 10,
        armorType: ArmorTypeEnum.STANDARD,
        sourceArmorType: 'PRIMITIVE',
      });
      expect(over).toEqual([
        expect.objectContaining({
          kind: 'over-allocation',
          allocatedPoints: 108,
          availablePoints: 107,
          armorType: ArmorTypeEnum.PRIMITIVE,
        }),
      ]);

      // Missing armorType must NOT invent Standard (16 pts/t)
      expect(
        validateBattleMechArmorLimits({
          tonnage: 50,
          totalArmorPoints: 108,
          armorTonnage: 1,
        }),
      ).toEqual([]);
    });

    it('enforces over-allocation in legacy ArmorMaximumRule when armorTonnage + armorType are present', () => {
      const result = ArmorMaximumRule.validate({
        unit: {
          tonnage: 50,
          armorTonnage: 5,
          armorType: ArmorTypeEnum.STANDARD, // 5 * 16 = 80 pts
          armorAllocation: {
            head: 9,
            centerTorso: 24,
            centerTorsoRear: 8,
            leftTorso: 18,
            leftTorsoRear: 6,
            rightTorso: 18,
            rightTorsoRear: 6, // total = 89 > 80
          },
          structure: {
            points: {
              head: 3,
              centerTorso: 16,
              leftTorso: 12,
              rightTorso: 12,
            },
          },
        },
        options: {},
        cache: new Map(),
      });
      expect(result.passed).toBe(false);
      expect(result.errors).toEqual([
        expect.objectContaining({
          ruleId: 'construction.armor_max',
          path: 'armorTonnage',
          expected: '<= 80',
          actual: '89',
        }),
      ]);
    });
  });
});
