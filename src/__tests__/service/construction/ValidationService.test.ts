/**
 * Validation Service Tests
 *
 * Tests for mech build validation.
 *
 * @spec openspec/specs/construction-services/spec.md
 */

import {
  IEditableMech,
  IEquipmentSlot,
} from '@/services/construction/editableMech.types';
import {
  ValidationService,
  getValidationService,
} from '@/services/construction/ValidationService';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { TechBase } from '@/types/enums/TechBase';

describe('ValidationService', () => {
  let service: ValidationService;

  beforeEach(() => {
    service = new ValidationService();
  });

  /**
   * Create a valid mock mech for testing
   */
  function createValidMech(
    overrides: Partial<IEditableMech> = {},
  ): IEditableMech {
    return {
      id: 'test-mech',
      chassis: 'Test',
      variant: 'Mech',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
      engineRating: 200,
      engineType: 'Standard',
      gyroType: 'Standard',
      structureType: 'Standard',
      armorType: 'Standard',
      heatSinkType: 'Single',
      heatSinkCount: 10,
      walkMP: 4,
      cockpitType: 'Standard',
      armorAllocation: {
        head: 9,
        centerTorso: 16,
        centerTorsoRear: 5,
        leftTorso: 12,
        leftTorsoRear: 4,
        rightTorso: 12,
        rightTorsoRear: 4,
        leftArm: 10,
        rightArm: 10,
        leftLeg: 12,
        rightLeg: 12,
      },
      equipment: [],
      isDirty: false,
      ...overrides,
    } as IEditableMech;
  }

  // ============================================================================
  // Singleton
  // ============================================================================
  describe('Singleton', () => {
    it('should export a singleton instance', () => {
      expect(getValidationService()).toBeInstanceOf(ValidationService);
    });
  });

  // ============================================================================
  // validate()
  // ============================================================================
  describe('validate()', () => {
    it('should return valid for proper mech', () => {
      const mech = createValidMech();
      const result = service.validate(mech);

      expect(result.isValid).toBe(true);
    });

    it('should aggregate all validation errors', () => {
      const mech = createValidMech({
        engineRating: 7, // Invalid: not multiple of 5 and too low
        heatSinkCount: 5, // Invalid: less than 10
        armorAllocation: {
          ...createValidMech().armorAllocation,
          head: 15, // Invalid: exceeds 9
        },
      });

      const result = service.validate(mech);

      expect(result.isValid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });
  });

  // ============================================================================
  // validateWeight()
  // ============================================================================
  describe('validateWeight()', () => {
    it('should pass for valid weight', () => {
      const mech = createValidMech();
      const errors = service.validateWeight(mech);

      expect(errors).toHaveLength(0);
    });

    it('should detect overweight', () => {
      // Create a mech with lots of armor and equipment
      const mech = createValidMech({
        tonnage: 20,
        engineRating: 200, // Very heavy for a 20-tonner
        heatSinkCount: 20,
        armorAllocation: {
          head: 9,
          centerTorso: 50,
          centerTorsoRear: 20,
          leftTorso: 40,
          leftTorsoRear: 15,
          rightTorso: 40,
          rightTorsoRear: 15,
          leftArm: 30,
          rightArm: 30,
          leftLeg: 30,
          rightLeg: 30,
        },
      });

      const errors = service.validateWeight(mech);

      expect(errors.some((e) => e.code === 'OVERWEIGHT')).toBe(true);
    });

    it('should account for armorType points-per-ton (MegaMek 48fcb2f64 TestEntity.java:588-598)', () => {
      // 50t mech: structure 5 + engine(200)=8.5 + gyro 2 + cockpit 3 + HS 0 = 18.5 t.
      // Remaining = 31.5 t. 264 points: Standard = 16.5 t (total 35 t, fits);
      // Hardened (8 pts/t) = 33.0 t (total 51.5 t > 50 t, OVERWEIGHT).
      const heavyArmor = {
        head: 9,
        centerTorso: 40,
        centerTorsoRear: 15,
        leftTorso: 30,
        leftTorsoRear: 10,
        rightTorso: 30,
        rightTorsoRear: 10,
        leftArm: 30,
        rightArm: 30,
        leftLeg: 30,
        rightLeg: 30,
      };
      const stdMech = createValidMech({
        tonnage: 50,
        engineRating: 200,
        heatSinkCount: 10,
        armorType: 'Standard',
        armorAllocation: heavyArmor,
      });
      const hardenedMech = createValidMech({
        tonnage: 50,
        engineRating: 200,
        heatSinkCount: 10,
        armorType: 'Hardened',
        armorAllocation: heavyArmor,
      });

      expect(service.validateWeight(stdMech)).toHaveLength(0);
      expect(
        service
          .validateWeight(hardenedMech)
          .some((e) => e.code === 'OVERWEIGHT'),
      ).toBe(true);
    });

    // A 20 t frame with a rating-300 engine is always overweight, so the OVERWEIGHT
    // details expose totalWeight and the per-type deltas can be read off it.
    function overweightTotal(overrides: Partial<IEditableMech>): number {
      const error = service
        .validateWeight(
          createValidMech({ tonnage: 20, engineRating: 300, ...overrides }),
        )
        .find((e) => e.code === 'OVERWEIGHT');
      return (error?.details as { totalWeight: number }).totalWeight;
    }

    // Standard fusion 19.0 t at rating 300; XL 9.5 t, XXL 6.5 t
    // (MegaMek 48fcb2f64 Engine.java:409, 416-423).
    it.each([
      [EngineType.XL_IS, TechBase.INNER_SPHERE, -9.5],
      [EngineType.XL_CLAN, TechBase.CLAN, -9.5],
      [EngineType.XXL, TechBase.INNER_SPHERE, -12.5],
      ['XXL', TechBase.CLAN, -12.5],
    ])(
      'engine weight for %s (%s) at rating 300 follows Engine.java:416-423',
      (engineType, techBase, deltaFromStandard) => {
        const std = overweightTotal({ techBase });
        expect(overweightTotal({ engineType, techBase }) - std).toBe(
          deltaFromStandard,
        );
      },
    );

    // MegaMek 48fcb2f64 TestMek.java:276-291, MiscType.java:6959-6962.
    // At 1.5 t per paid sink one more compact sink crosses the tonnage limit.
    it.each([
      ['Standard', 27, 51],
      ['ICE', 11, 50.5],
    ] as const)(
      'reports the first overweight compact sink with %s power',
      (engineType, count, totalWeight) => {
        const validate = (heatSinkCount: number) =>
          service.validateWeight(
            createValidMech({
              engineType,
              heatSinkType: 'COMPACT',
              heatSinkCount,
            }),
          );
        expect(validate(count - 1)).toHaveLength(0);
        expect(validate(count)).toMatchObject([
          { code: 'OVERWEIGHT', details: { totalWeight, maxWeight: 50 } },
        ]);
      },
    );

    // Base 3 t at rating 300; XL /2, Compact x1.5, Heavy-Duty/Superheavy x2, None 0
    // (MegaMek 48fcb2f64 TestMek.java:249-263).
    it.each([
      [GyroType.XL, -1.5],
      [GyroType.COMPACT, 1.5],
      [GyroType.HEAVY_DUTY, 3],
      [GyroType.SUPERHEAVY, 3],
      [GyroType.NONE, -3],
    ])(
      'gyro weight for %s at rating 300 follows TestMek.java:249-263',
      (gyroType, deltaFromStandard) => {
        const std = overweightTotal({});
        expect(overweightTotal({ gyroType }) - std).toBe(deltaFromStandard);
      },
    );
  });

  // ============================================================================
  // validateArmor()
  // ============================================================================
  describe('validateArmor()', () => {
    it('should pass for valid armor', () => {
      const mech = createValidMech();
      const errors = service.validateArmor(mech);

      expect(errors).toHaveLength(0);
    });

    it('should detect head armor exceeding 9', () => {
      const mech = createValidMech({
        armorAllocation: {
          ...createValidMech().armorAllocation,
          head: 15,
        },
      });

      const errors = service.validateArmor(mech);

      expect(errors.some((e) => e.code === 'ARMOR_EXCEEDS_MAX')).toBe(true);
      expect(errors[0].field).toBe('head');
    });

    it('should allow exactly 9 head armor', () => {
      const mech = createValidMech({
        armorAllocation: {
          ...createValidMech().armorAllocation,
          head: 9,
        },
      });

      const errors = service.validateArmor(mech);

      expect(errors).toHaveLength(0);
    });
  });

  // ============================================================================
  // validateCriticalSlots()
  // ============================================================================
  describe('validateCriticalSlots()', () => {
    it('should pass for valid slot count', () => {
      const mech = createValidMech({
        equipment: [
          { equipmentId: 'eq-1', location: 'rightArm', slotIndex: 0 },
          { equipmentId: 'eq-2', location: 'rightArm', slotIndex: 1 },
        ] as readonly IEquipmentSlot[],
      });

      const errors = service.validateCriticalSlots(mech);

      expect(errors).toHaveLength(0);
    });

    it('should detect slots exceeding max in location', () => {
      // Create equipment that exceeds 6 slots in head
      const equipment = Array(10)
        .fill(null)
        .map((_, i) => ({
          equipmentId: `eq-${i}`,
          location: 'head',
          slotIndex: i,
        })) as IEquipmentSlot[];
      const mech = createValidMech({ equipment });

      const errors = service.validateCriticalSlots(mech);

      expect(errors.some((e) => e.code === 'SLOTS_EXCEEDED')).toBe(true);
    });

    it('should validate each location separately', () => {
      const mech = createValidMech({
        equipment: [
          ...Array(6)
            .fill(null)
            .map((_, i) => ({
              equipmentId: 'eq',
              location: 'leftArm',
              slotIndex: i,
            })),
          ...Array(6)
            .fill(null)
            .map((_, i) => ({
              equipmentId: 'eq',
              location: 'rightArm',
              slotIndex: i,
            })),
        ],
      });

      const errors = service.validateCriticalSlots(mech);

      // 6 slots in each arm should be fine (max is 12)
      expect(errors).toHaveLength(0);
    });
  });

  // ============================================================================
  // validateTechLevel()
  // ============================================================================
  describe('validateTechLevel()', () => {
    it('should return empty array (stub implementation)', () => {
      const mech = createValidMech();
      const errors = service.validateTechLevel(mech);

      // Currently a stub
      expect(Array.isArray(errors)).toBe(true);
    });
  });

  // ============================================================================
  // Engine Validation (private)
  // ============================================================================
  describe('Engine Validation', () => {
    it('should detect engine rating below 10', () => {
      const mech = createValidMech({ engineRating: 5 });
      const result = service.validate(mech);

      expect(
        result.errors.some((e) => e.code === 'INVALID_ENGINE_RATING'),
      ).toBe(true);
    });

    it('should detect engine rating above 400', () => {
      const mech = createValidMech({ engineRating: 450 });
      const result = service.validate(mech);

      expect(
        result.errors.some((e) => e.code === 'INVALID_ENGINE_RATING'),
      ).toBe(true);
    });

    it('should detect engine rating not multiple of 5', () => {
      const mech = createValidMech({ engineRating: 203 });
      const result = service.validate(mech);

      expect(
        result.errors.some((e) => e.code === 'INVALID_ENGINE_RATING'),
      ).toBe(true);
    });

    it('should pass valid engine ratings', () => {
      const validRatings = [100, 150, 200, 250, 300, 400];

      for (const rating of validRatings) {
        const mech = createValidMech({ engineRating: rating });
        const result = service.validate(mech);

        expect(
          result.errors.filter((e) => e.code === 'INVALID_ENGINE_RATING'),
        ).toHaveLength(0);
      }
    });
  });

  // ============================================================================
  // Heat Sink Validation (private)
  // ============================================================================
  describe('Heat Sink Validation', () => {
    it('should detect less than 10 heat sinks', () => {
      const mech = createValidMech({ heatSinkCount: 5 });
      const result = service.validate(mech);

      expect(
        result.errors.some((e) => e.code === 'INSUFFICIENT_HEAT_SINKS'),
      ).toBe(true);
    });

    it('should pass with exactly 10 heat sinks', () => {
      const mech = createValidMech({ heatSinkCount: 10 });
      const result = service.validate(mech);

      expect(
        result.errors.filter((e) => e.code === 'INSUFFICIENT_HEAT_SINKS'),
      ).toHaveLength(0);
    });

    it('should pass with more than 10 heat sinks', () => {
      const mech = createValidMech({ heatSinkCount: 20 });
      const result = service.validate(mech);

      expect(
        result.errors.filter((e) => e.code === 'INSUFFICIENT_HEAT_SINKS'),
      ).toHaveLength(0);
    });

    // MegaMek 48fcb2f64 TestMek.java:749-755 with Engine.java:480-494.
    it('uses the engine weight-free count as the minimum', () => {
      const insufficient = (engineType: string, heatSinkCount: number) =>
        service
          .validate(createValidMech({ engineType, heatSinkCount }))
          .errors.filter((e) => e.code === 'INSUFFICIENT_HEAT_SINKS');
      expect(insufficient('ICE', 0)).toHaveLength(0);
      expect(insufficient('Fission', 4)).toHaveLength(1);
      expect(insufficient('Fission', 5)).toHaveLength(0);
      expect(insufficient('Fuel Cell', 1)).toHaveLength(0);
    });

    // TestMek.java:276-291: heat sink tons are the count less weight-free.
    it('charges every heat sink on an ICE engine in the weight check', () => {
      const totalWeight = (engineType: string) => {
        const mech = createValidMech({
          engineType,
          heatSinkCount: 10,
          tonnage: 20,
          engineRating: 300,
        });
        const overweight = service
          .validateWeight(mech)
          .find((e) => e.code === 'OVERWEIGHT');
        return (overweight?.details as { totalWeight: number }).totalWeight;
      };
      // Standard 300 is 19 t; ICE doubles it to 38 t and adds 10 t of sinks.
      expect(totalWeight('ICE') - totalWeight('Standard')).toBe(19 + 10);
    });
  });

  // ============================================================================
  // canAddEquipment()
  // ============================================================================
  describe('canAddEquipment()', () => {
    it('should allow adding to empty location', () => {
      const mech = createValidMech({ equipment: [] });

      expect(service.canAddEquipment(mech, 'medium-laser', 'rightArm')).toBe(
        true,
      );
    });

    it('should allow adding to partially filled location', () => {
      const mech = createValidMech({
        equipment: [
          { equipmentId: 'eq-1', location: 'rightArm', slotIndex: 0 },
        ] as readonly IEquipmentSlot[],
      });

      expect(service.canAddEquipment(mech, 'medium-laser', 'rightArm')).toBe(
        true,
      );
    });

    it('should prevent adding to full location', () => {
      const equipment = Array(12).fill({ id: 'eq', location: 'rightArm' });
      const mech = createValidMech({ equipment });

      expect(service.canAddEquipment(mech, 'medium-laser', 'rightArm')).toBe(
        false,
      );
    });

    it('should handle head with 6 slot limit', () => {
      const equipment = Array(6).fill({ id: 'eq', location: 'head' });
      const mech = createValidMech({ equipment });

      expect(service.canAddEquipment(mech, 'equipment', 'head')).toBe(false);
    });

    it('should handle leg locations with 6 slot limit', () => {
      const equipment = Array(6).fill({ id: 'eq', location: 'leftLeg' });
      const mech = createValidMech({ equipment });

      expect(service.canAddEquipment(mech, 'equipment', 'leftLeg')).toBe(false);
    });
  });
});
