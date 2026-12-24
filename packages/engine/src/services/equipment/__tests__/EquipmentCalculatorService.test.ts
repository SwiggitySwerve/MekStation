/**
 * Equipment Calculator Service Tests
 *
 * Tests for variable equipment property calculations.
 * Uses mock FormulaRegistry and FormulaEvaluator.
 */

import type { IFormulaRegistry } from '@/services/equipment/FormulaRegistry';

import { EquipmentCalculatorService } from '@/services/equipment/EquipmentCalculatorService';
import { FormulaEvaluator } from '@/services/equipment/FormulaEvaluator';

import { createMockFormulaRegistry } from './MockFormulaRegistry';

describe('EquipmentCalculatorService', () => {
  let service: EquipmentCalculatorService;
  let mockRegistry: jest.Mocked<IFormulaRegistry>;

  beforeEach(() => {
    mockRegistry = createMockFormulaRegistry();
    service = new EquipmentCalculatorService(
      mockRegistry,
      new FormulaEvaluator(),
    );
  });

  // ============================================================================
  // Initialization
  // ============================================================================
  describe('initialize', () => {
    it('should initialize the registry', async () => {
      await service.initialize();
      expect(mockRegistry.initialize).toHaveBeenCalled();
    });
  });

  // ============================================================================
  // isVariable
  // ============================================================================
  describe('isVariable', () => {
    it('should return true for known variable equipment', () => {
      expect(service.isVariable('targeting-computer-is')).toBe(true);
      expect(service.isVariable('masc-is')).toBe(true);
      expect(service.isVariable('hatchet')).toBe(true);
    });

    it('should return false for unknown equipment', () => {
      expect(service.isVariable('medium-laser')).toBe(false);
      expect(service.isVariable('unknown')).toBe(false);
    });
  });

  // ============================================================================
  // getRequiredContext
  // ============================================================================
  describe('getRequiredContext', () => {
    it('should return required context for targeting computer', () => {
      const context = service.getRequiredContext('targeting-computer-is');
      expect(context).toContain('directFireWeaponTonnage');
    });

    it('should return required context for MASC', () => {
      const context = service.getRequiredContext('masc-is');
      expect(context).toContain('tonnage');
      // MASC now uses tonnage-based formula, not engine rating
      expect(context).not.toContain('engineRating');
    });

    it('should return required context for physical weapons', () => {
      const context = service.getRequiredContext('hatchet');
      expect(context).toContain('tonnage');
    });

    it('should return empty array for unknown equipment', () => {
      expect(service.getRequiredContext('unknown')).toEqual([]);
    });
  });

  // ============================================================================
  // getAllVariableEquipmentIds
  // ============================================================================
  describe('getAllVariableEquipmentIds', () => {
    it('should return all variable equipment IDs', () => {
      const ids = service.getAllVariableEquipmentIds();
      expect(ids).toContain('targeting-computer-is');
      expect(ids).toContain('targeting-computer-clan');
      expect(ids).toContain('masc-is');
      expect(ids).toContain('hatchet');
      expect(ids).toContain('sword');
    });

    it('should return unique IDs', () => {
      const ids = service.getAllVariableEquipmentIds();
      const uniqueIds = new Set(ids);
      expect(uniqueIds.size).toBe(ids.length);
    });
  });

  // ============================================================================
  // calculateProperties - Targeting Computer
  // ============================================================================
  describe('calculateProperties - Targeting Computer', () => {
    describe('IS Targeting Computer', () => {
      // Weight = ceil(directFireWeaponTonnage / 4)
      // Slots = weight
      // Cost = weight × 10000

      it.each([
        [4, 1, 1, 10000], // 4 tons → 1 ton, 1 slot, 10000 C-Bills
        [8, 2, 2, 20000], // 8 tons → 2 tons, 2 slots, 20000 C-Bills
        [12, 3, 3, 30000], // 12 tons → 3 tons
        [16, 4, 4, 40000], // 16 tons → 4 tons
        [5, 2, 2, 20000], // 5 tons → ceil(5/4) = 2 tons
      ])(
        '%d ton weapons: %d ton, %d slots, %d cost',
        (weapons, expectedWeight, expectedSlots, expectedCost) => {
          const result = service.calculateProperties('targeting-computer-is', {
            directFireWeaponTonnage: weapons,
          });

          expect(result.weight).toBe(expectedWeight);
          expect(result.criticalSlots).toBe(expectedSlots);
          expect(result.costCBills).toBe(expectedCost);
        },
      );
    });

    describe('Clan Targeting Computer', () => {
      // Weight = ceil(directFireWeaponTonnage / 5)
      it.each([
        [5, 1], // ceil(5/5) = 1
        [10, 2], // ceil(10/5) = 2
        [15, 3], // ceil(15/5) = 3
        [6, 2], // ceil(6/5) = 2
      ])('%d ton weapons: %d ton TC', (weapons, expectedWeight) => {
        const result = service.calculateProperties('targeting-computer-clan', {
          directFireWeaponTonnage: weapons,
        });
        expect(result.weight).toBe(expectedWeight);
      });
    });
  });

  // ============================================================================
  // calculateProperties - MASC
  // ============================================================================
  describe('calculateProperties - MASC', () => {
    describe('IS MASC', () => {
      // Weight = tonnage / 20, rounded to nearest whole ton
      // Slots = weight

      it.each([
        [20, 1], // 20 / 20 = 1.0 → 1 ton
        [50, 3], // 50 / 20 = 2.5 → 3 tons (rounds up at .5)
        [75, 4], // 75 / 20 = 3.75 → 4 tons
        [85, 4], // 85 / 20 = 4.25 → 4 tons (rounds down)
        [90, 5], // 90 / 20 = 4.5 → 5 tons (rounds up at .5)
        [100, 5], // 100 / 20 = 5.0 → 5 tons
      ])('%d ton mech: %d ton MASC', (tonnage, expectedWeight) => {
        const result = service.calculateProperties('masc-is', {
          tonnage,
        });
        expect(result.weight).toBe(expectedWeight);
        expect(result.criticalSlots).toBe(expectedWeight); // Slots = weight
      });
    });

    describe('Clan MASC', () => {
      // Weight = tonnage / 25, rounded to nearest whole ton
      it.each([
        [25, 1], // 25 / 25 = 1.0 → 1 ton
        [50, 2], // 50 / 25 = 2.0 → 2 tons
        [75, 3], // 75 / 25 = 3.0 → 3 tons
        [100, 4], // 100 / 25 = 4.0 → 4 tons
      ])('%d ton mech: %d ton Clan MASC', (tonnage, expectedWeight) => {
        const result = service.calculateProperties('masc-clan', {
          tonnage,
        });
        expect(result.weight).toBe(expectedWeight);
      });

      it('should weigh less than IS MASC for same tonnage', () => {
        const isResult = service.calculateProperties('masc-is', {
          tonnage: 75,
        });
        const clanResult = service.calculateProperties('masc-clan', {
          tonnage: 75,
        });

        expect(clanResult.weight).toBeLessThan(isResult.weight);
      });
    });
  });

  // MASC price: engine rating x MASC tons x 1000 (MiscType.java:959-966).
  describe('MASC price', () => {
    it.each([
      ['masc-is', 75, 300, 4, 1_200_000],
      ['masc-clan', 75, 300, 3, 900_000],
    ])(
      '%s at %d tons with a %d engine',
      (id, tonnage, engineRating, weight, costCBills) => {
        expect(
          service.calculateProperties(id, { tonnage, engineRating }),
        ).toMatchObject({ weight, costCBills });
      },
    );

    it('sizes without an engine rating and states no price', () => {
      const result = service.calculateProperties('masc-is', { tonnage: 75 });
      expect(result.weight).toBe(4);
      expect(result.costCBills).toBeUndefined();
    });
  });

  // ============================================================================
  // calculateProperties - Supercharger
  // ============================================================================
  describe('calculateProperties - Supercharger', () => {
    // Weight = engineWeight × 10%, rounded up to nearest 0.5 ton
    // Slots = 1 (fixed)

    it.each([
      [3, 0.5], // 3 ton engine: 0.3 → ceil to 0.5
      [5, 0.5], // 5 ton engine: 0.5 → 0.5
      [8, 1], // 8 ton engine: 0.8 → ceil to 1
      [10, 1], // 10 ton engine: 1.0 → 1
      [12, 1.5], // 12 ton engine: 1.2 → ceil to 1.5
      [15, 1.5], // 15 ton engine: 1.5 → 1.5
      [19, 2], // 19 ton engine: 1.9 → ceil to 2
      [25, 2.5], // 25 ton engine: 2.5 → 2.5
      [35, 3.5], // 35 ton engine: 3.5 → 3.5
      [45, 4.5], // 45 ton engine: 4.5 → 4.5
      [52, 5.5], // 52 ton engine: 5.2 → ceil to 5.5
    ])('%d ton engine: %s ton Supercharger', (engineWeight, expectedWeight) => {
      const result = service.calculateProperties('supercharger', {
        engineWeight,
      });
      expect(result.weight).toBe(expectedWeight);
      expect(result.criticalSlots).toBe(1); // Always 1 slot
    });
  });

  // ============================================================================
  // calculateProperties - Physical Weapons
  // ============================================================================
  describe('calculateProperties - Physical Weapons', () => {
    describe('Hatchet', () => {
      // Weight = ceil(tonnage / 15)
      // Slots = weight
      // Damage = ceil(tonnage / 5)

      it.each([
        [20, 2, 2, 4], // 20 tons: weight 2, slots 2, damage 4
        [50, 4, 4, 10], // 50 tons: weight 4, slots 4, damage 10
        [75, 5, 5, 15], // 75 tons: weight 5, slots 5, damage 15
        [100, 7, 7, 20], // 100 tons: weight 7, slots 7, damage 20
      ])(
        '%d ton mech: %d ton, %d slots, %d damage',
        (tonnage, expectedWeight, expectedSlots, expectedDamage) => {
          const result = service.calculateProperties('hatchet', { tonnage });

          expect(result.weight).toBe(expectedWeight);
          expect(result.criticalSlots).toBe(expectedSlots);
          expect(result.damage).toBe(expectedDamage);
        },
      );
    });

    describe('Sword', () => {
      // Weight = ceil(tonnage / 15)
      // Slots = weight (EQUALS_WEIGHT)
      // Damage = floor(tonnage / 10) + 1

      it.each([
        [50, 4, 4, 6], // 50 tons: weight ceil(50/15)=4, slots 4, damage floor(50/10)+1=6
        [75, 5, 5, 8], // 75 tons: weight ceil(75/15)=5, slots 5, damage floor(75/10)+1=8
        [100, 7, 7, 11], // 100 tons: weight ceil(100/15)=7, slots 7, damage floor(100/10)+1=11
      ])(
        '%d ton mech: %d ton, %d slots, %d damage',
        (tonnage, expectedWeight, expectedSlots, expectedDamage) => {
          const result = service.calculateProperties('sword', { tonnage });

          expect(result.weight).toBe(expectedWeight);
          expect(result.criticalSlots).toBe(expectedSlots);
          expect(result.damage).toBe(expectedDamage);
        },
      );
    });
  });

  // ============================================================================
  // calculateProperties - Supercharger
  // ============================================================================
  describe('calculateProperties - Supercharger', () => {
    // Weight = engineWeight × 0.1, rounded to 0.5 (multiplyRound)
    // Slots = 1 (fixed)
    // Cost = engineRating × 10000 (MiscType.java:949-958 at 48fcb2f64)

    it.each([
      [8.5, 100, 1, 1, 1_000_000], // 8.5 × 0.1 = 0.85 → ceil to 1.0
      [19, 300, 2, 1, 3_000_000], // 19 × 0.1 = 1.9 → ceil to 2.0
      [52.5, 400, 5.5, 1, 4_000_000], // 52.5 × 0.1 = 5.25 → ceil to 5.5
    ])(
      'engine weight %d, rating %d: %d ton, %d slot, %d cost',
      (
        engineWeight,
        engineRating,
        expectedWeight,
        expectedSlots,
        expectedCost,
      ) => {
        const result = service.calculateProperties('supercharger', {
          engineWeight,
          engineRating,
        });

        expect(result.weight).toBe(expectedWeight);
        expect(result.criticalSlots).toBe(expectedSlots);
        expect(result.costCBills).toBe(expectedCost);
      },
    );
  });

  // ============================================================================
  // Error Handling
  // ============================================================================
  describe('Error Handling', () => {
    it('should throw for unknown equipment', () => {
      expect(() =>
        service.calculateProperties('unknown-equipment', {}),
      ).toThrow('Unknown variable equipment');
    });

    it('should throw for missing required context', () => {
      expect(() =>
        service.calculateProperties('targeting-computer-is', {}),
      ).toThrow('Missing required context');
    });

    it('should throw for partial context (targeting computer)', () => {
      // Targeting computer requires directFireWeaponTonnage
      expect(() =>
        service.calculateProperties('targeting-computer-is', { tonnage: 75 }),
      ).toThrow('Missing required context');
    });

    it('should not throw for MASC with only tonnage', () => {
      // MASC now only requires tonnage (not engine rating)
      expect(() =>
        service.calculateProperties('masc-is', { tonnage: 75 }),
      ).not.toThrow();
    });
  });

  // ============================================================================
  // Return Value Structure
  // ============================================================================
  describe('Return Value Structure', () => {
    it('should always include weight, slots, and cost', () => {
      const result = service.calculateProperties('targeting-computer-is', {
        directFireWeaponTonnage: 8,
      });

      expect(result).toHaveProperty('weight');
      expect(result).toHaveProperty('criticalSlots');
      expect(result).toHaveProperty('costCBills');

      expect(typeof result.weight).toBe('number');
      expect(typeof result.criticalSlots).toBe('number');
      expect(typeof result.costCBills).toBe('number');
    });

    it('should include damage for physical weapons', () => {
      const result = service.calculateProperties('hatchet', { tonnage: 50 });
      expect(result).toHaveProperty('damage');
      expect(typeof result.damage).toBe('number');
    });

    it('should not include damage for non-physical equipment', () => {
      const result = service.calculateProperties('targeting-computer-is', {
        directFireWeaponTonnage: 8,
      });
      expect(result.damage).toBeUndefined();
    });
  });
});
