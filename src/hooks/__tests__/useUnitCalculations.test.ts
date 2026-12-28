/**
 * Unit Calculations Hook Tests
 *
 * Tests for weight and critical slot calculations, especially
 * verifying the differences between Inner Sphere and Clan components.
 *
 * Key Tech Base Differences:
 * - XL Engine: IS = 3 side slots, Clan = 2 side slots
 * - Endo Steel: IS = 14 slots, Clan = 7 slots
 * - Double Heat Sinks: IS = 3 slots, Clan = 2 slots
 * - Ferro-Fibrous: IS = 14 slots, Clan = 7 slots
 */

import { renderHook } from '@testing-library/react';

import { useUnitCalculations } from '@/hooks/useUnitCalculations';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { IComponentSelections } from '@/unit-editor/multiUnitTabs';

import {
  createISComponentSelections,
  createISXLComponentSelections,
  createClanComponentSelections,
} from '../../stores/__tests__/storeTestHelpers';

describe('useUnitCalculations', () => {
  // ===========================================================================
  // Engine Weight Calculations
  // ===========================================================================
  describe('Engine Weight Calculations', () => {
    it('should calculate XL IS engine weight (0.5x standard)', () => {
      const standardSelections: IComponentSelections = {
        ...createISComponentSelections(50),
        engineRating: 200,
        engineType: EngineType.STANDARD,
      };

      const xlSelections: IComponentSelections = {
        ...createISComponentSelections(50),
        engineRating: 200,
        engineType: EngineType.XL_IS,
      };

      const { result: standardResult } = renderHook(() =>
        useUnitCalculations(50, standardSelections),
      );
      const { result: xlResult } = renderHook(() =>
        useUnitCalculations(50, xlSelections),
      );

      // XL engine should be approximately half the weight
      expect(xlResult.current.engineWeight).toBeLessThan(
        standardResult.current.engineWeight,
      );
    });
  });

  // ===========================================================================
  // Engine Critical Slot Calculations - KEY TECH BASE DIFFERENCE
  // ===========================================================================
  describe('Engine Critical Slot Calculations', () => {
    it.each([
      // XL IS engine: 6 CT + 3 per side torso = 12 total
      [
        'XL IS engine slots (6 CT + 3+3 side = 12)',
        createISComponentSelections,
        EngineType.XL_IS,
        12,
      ],
      // XL Clan engine: 6 CT + 2 per side torso = 10 total
      [
        'XL Clan engine slots (6 CT + 2+2 side = 10)',
        createClanComponentSelections,
        EngineType.XL_CLAN,
        10,
      ],
      // Light engine: 6 CT + 2 per side torso = 10 total
      [
        'Light engine slots (6 CT + 2+2 side = 10)',
        createISComponentSelections,
        EngineType.LIGHT,
        10,
      ],
    ])('should calculate %s', (_case, selections, engineType, slots) => {
      const { result } = renderHook(() =>
        useUnitCalculations(50, { ...selections(50), engineType }),
      );

      expect(result.current.engineSlots).toBe(slots);
    });
  });

  // ===========================================================================
  // Gyro Calculations
  // ===========================================================================
  describe('Gyro Calculations', () => {
    it('should calculate XL gyro slots (6)', () => {
      const { result } = renderHook(() =>
        useUnitCalculations(50, {
          ...createISComponentSelections(50),
          gyroType: GyroType.XL,
        }),
      );

      expect(result.current.gyroSlots).toBe(6);
    });
  });

  // ===========================================================================
  // Internal Structure Calculations - KEY TECH BASE DIFFERENCE
  // ===========================================================================
  describe('Internal Structure Calculations', () => {
    it.each([
      [
        'standard structure slots (0)',
        createISComponentSelections,
        InternalStructureType.STANDARD,
        0,
      ],
      [
        'IS Endo Steel slots (14)',
        createISComponentSelections,
        InternalStructureType.ENDO_STEEL_IS,
        14,
      ],
      [
        'Clan Endo Steel slots (7)',
        createClanComponentSelections,
        InternalStructureType.ENDO_STEEL_CLAN,
        7,
      ],
    ])(
      'should calculate %s',
      (_case, selections, internalStructureType, slots) => {
        const { result } = renderHook(() =>
          useUnitCalculations(50, {
            ...selections(50),
            internalStructureType,
          }),
        );

        expect(result.current.structureSlots).toBe(slots);
      },
    );

    it('should calculate Endo Steel structure weight (5% of tonnage)', () => {
      const { result } = renderHook(() =>
        useUnitCalculations(50, {
          ...createISComponentSelections(50),
          internalStructureType: InternalStructureType.ENDO_STEEL_IS,
        }),
      );

      // 50 tons * 5% = 2.5 tons
      expect(result.current.structureWeight).toBe(2.5);
    });
  });

  // ===========================================================================
  // Heat Sink Calculations - KEY TECH BASE DIFFERENCE
  // ===========================================================================
  describe('Heat Sink Calculations', () => {
    it('should calculate Clan Double heat sink slots (2 per external)', () => {
      const { result } = renderHook(() =>
        useUnitCalculations(50, {
          ...createClanComponentSelections(50),
          engineRating: 200, // 8 integral
          heatSinkType: HeatSinkType.DOUBLE_CLAN,
          heatSinkCount: 12, // 4 external
        }),
      );

      // 4 external Clan doubles = 8 slots
      expect(result.current.heatSinkSlots).toBe(8);
    });
  });

  it('counts a slot only for an arm actuator that is there', () => {
    const slots = (hand: boolean, lowerArm: boolean) =>
      renderHook(() =>
        useUnitCalculations(50, {
          ...createISComponentSelections(50),
          armActuators: { [MechLocation.LEFT_ARM]: { hand, lowerArm } },
        }),
      ).result.current.totalSystemSlots;
    expect(slots(true, true) - slots(false, true)).toBe(1);
    expect(slots(true, true) - slots(false, false)).toBe(2);
  });

  // ===========================================================================
  // Armor Weight Calculations - Based on armorTonnage, NOT allocated points
  // ===========================================================================
  describe('Armor Weight Calculations', () => {
    it('should use armorTonnage regardless of armor type', () => {
      const armorTonnage = 8;

      // Standard armor
      const { result: standardResult } = renderHook(() =>
        useUnitCalculations(
          50,
          {
            ...createISComponentSelections(50),
            armorType: ArmorTypeEnum.STANDARD,
          },
          armorTonnage,
        ),
      );

      // Ferro-Fibrous armor (different points per ton, but weight is still armorTonnage)
      const { result: ferroResult } = renderHook(() =>
        useUnitCalculations(
          50,
          {
            ...createISComponentSelections(50),
            armorType: ArmorTypeEnum.FERRO_FIBROUS_IS,
          },
          armorTonnage,
        ),
      );

      // Both should have the same armor weight (armorTonnage)
      expect(standardResult.current.armorWeight).toBe(armorTonnage);
      expect(ferroResult.current.armorWeight).toBe(armorTonnage);
    });

    it('should handle fractional armor tonnage (0.5 ton increments)', () => {
      const { result: halfTon } = renderHook(() =>
        useUnitCalculations(50, createISComponentSelections(50), 5.5),
      );

      const { result: wholeTon } = renderHook(() =>
        useUnitCalculations(50, createISComponentSelections(50), 6),
      );

      expect(halfTon.current.armorWeight).toBe(5.5);
      expect(wholeTon.current.armorWeight).toBe(6);
    });

    it('should include armor weight in total structural weight', () => {
      const armorTonnage = 10;

      const { result } = renderHook(() =>
        useUnitCalculations(50, createISComponentSelections(50), armorTonnage),
      );

      const expectedTotal =
        result.current.engineWeight +
        result.current.gyroWeight +
        result.current.structureWeight +
        result.current.cockpitWeight +
        result.current.heatSinkWeight +
        result.current.armorWeight;

      expect(result.current.totalStructuralWeight).toBe(expectedTotal);
      // Also verify armor weight is included
      expect(result.current.armorWeight).toBe(armorTonnage);
    });
  });

  // ===========================================================================
  // Movement Calculations
  // ===========================================================================
  describe('Movement Calculations', () => {
    it('should calculate run MP (1.5x walk, rounded up)', () => {
      const { result: walk4 } = renderHook(() =>
        useUnitCalculations(50, {
          ...createISComponentSelections(50),
          engineRating: 200, // Walk 4
        }),
      );

      const { result: walk5 } = renderHook(() =>
        useUnitCalculations(50, {
          ...createISComponentSelections(50),
          engineRating: 250, // Walk 5
        }),
      );

      // Walk 4 * 1.5 = 6
      expect(walk4.current.runMP).toBe(6);
      // Walk 5 * 1.5 = 7.5 -> 8
      expect(walk5.current.runMP).toBe(8);
    });
  });

  // ===========================================================================
  // Complete Build Comparisons
  // ===========================================================================
  describe('Complete Build Comparisons', () => {
    it('should show significant slot savings for full Clan build vs IS build', () => {
      // Full IS XL build
      const isXLBuild: IComponentSelections = {
        ...createISXLComponentSelections(50),
        heatSinkCount: 12, // 4 external with rating 200
        armorType: ArmorTypeEnum.STANDARD,
      };

      // Full Clan XL build
      const clanXLBuild: IComponentSelections = {
        ...createClanComponentSelections(50),
        heatSinkCount: 12, // 4 external with rating 200
        armorType: ArmorTypeEnum.STANDARD,
      };

      const { result: isResult } = renderHook(() =>
        useUnitCalculations(50, isXLBuild),
      );

      const { result: clanResult } = renderHook(() =>
        useUnitCalculations(50, clanXLBuild),
      );

      // Clan should use fewer slots in totalSystemSlots:
      // Engine: 10 vs 12 (2 fewer)
      // Note: Endo Steel and Heat Sinks are now tracked in equipment array, not totalSystemSlots
      // So totalSystemSlots only differs by engine slots (2 fewer for Clan XL)
      const expectedSlotSavings = 2; // Only engine difference
      expect(
        isResult.current.totalSystemSlots - clanResult.current.totalSystemSlots,
      ).toBe(expectedSlotSavings);

      // Heat sink slots still tracked for reference:
      // IS Double: 4 external × 3 slots = 12
      // Clan Double: 4 external × 2 slots = 8
      expect(isResult.current.heatSinkSlots).toBe(12);
      expect(clanResult.current.heatSinkSlots).toBe(8);
    });
  });

  // ===========================================================================
  // Edge Cases
  // ===========================================================================
  describe('Edge Cases', () => {
    it('should handle minimum tonnage (20 tons)', () => {
      const { result } = renderHook(() =>
        useUnitCalculations(20, {
          ...createISComponentSelections(20),
          engineRating: 160, // Walk 8
        }),
      );

      expect(result.current.structureWeight).toBe(2); // 20 * 0.10 = 2
      expect(result.current.walkMP).toBe(8);
    });

    it('should handle maximum tonnage (100 tons)', () => {
      const { result } = renderHook(() =>
        useUnitCalculations(100, {
          ...createISComponentSelections(100),
          engineRating: 300, // Walk 3
        }),
      );

      expect(result.current.structureWeight).toBe(10); // 100 * 0.10 = 10
      expect(result.current.walkMP).toBe(3);
    });

    it('should handle more heat sinks than integral capacity', () => {
      const { result } = renderHook(() =>
        useUnitCalculations(50, {
          ...createISComponentSelections(50),
          engineRating: 100, // 4 integral
          heatSinkType: HeatSinkType.SINGLE,
          heatSinkCount: 20, // 16 external
        }),
      );

      expect(result.current.integralHeatSinks).toBe(4);
      expect(result.current.externalHeatSinks).toBe(16);
      expect(result.current.heatSinkSlots).toBe(16);
    });
  });
});
