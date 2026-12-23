import { renderHook } from '@testing-library/react';

import { useUnitCalculations } from '@/hooks/useUnitCalculations';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { TechBase } from '@/types/enums/TechBase';
import { makeMount } from '@/utils/construction/__tests__/mechEquipmentWeightTerms.test-helpers';

describe('mechEquipmentWeightTerms', () => {
  describe('installed mass from live editor selections', () => {
    // MegaMek 48fcb2f64a1b, TestEntity.java:993-1033,2069-2078.
    // Vary the last installed item without changing structural pricing.
    const base = {
      engineType: EngineType.STANDARD,
      engineRating: 200,
      gyroType: GyroType.STANDARD,
      internalStructureType: InternalStructureType.STANDARD,
      cockpitType: CockpitType.STANDARD,
      heatSinkType: HeatSinkType.SINGLE,
      heatSinkCount: 10,
      armorType: ArmorTypeEnum.STANDARD,
      techBase: TechBase.INNER_SPHERE,
    };

    it('keeps the exact editor sum and native verifier result separate on edits', () => {
      const { result, rerender } = renderHook(
        (weight: number) =>
          useUnitCalculations(
            50,
            {
              ...base,
              equipment: [makeMount({ equipmentId: 'cargo', weight })],
            },
            4,
          ),
        { initialProps: 0.25 },
      );
      expect(result.current.totalStructuralWeight).toBe(22.5);
      expect(result.current.installedMass).toMatchObject({
        payload: 0.25,
        mounted: 0.25,
        exact: 22.75,
        verifierRounded: 23,
        terms: { getWeightMiscEquip: 0.25 },
      });
      rerender(0.0004);
      expect(result.current.installedMass).toMatchObject({
        exact: 22.5004,
        verifierRounded: 22.5,
      });
      rerender(0.004);
      expect(result.current.installedMass).toMatchObject({
        exact: 22.504,
        verifierRounded: 23,
      });
      rerender(0);
      expect(result.current.installedMass).toMatchObject({
        payload: 0,
        mounted: 0,
        exact: 22.5,
        verifierRounded: 22.5,
      });
    });

    it('distinguishes an unknown inventory from a known empty inventory', () => {
      const { result } = renderHook(() => ({
        unknown: useUnitCalculations(50, base),
        unknownTech: useUnitCalculations(50, {
          ...base,
          techBase: undefined,
          equipment: [],
        }),
        empty: useUnitCalculations(50, { ...base, equipment: [] }),
        invalid: useUnitCalculations(50, {
          ...base,
          equipment: [makeMount({ equipmentId: 'cargo', weight: NaN })],
        }),
      }));
      expect(result.current.unknown.installedMass).toBeUndefined();
      expect(result.current.unknownTech.installedMass).toBeUndefined();
      expect(result.current.empty.installedMass).toMatchObject({
        payload: 0,
        mounted: 0,
        exact: 18.5,
        verifierRounded: 18.5,
      });
      expect(result.current.invalid.installedMass).toBeUndefined();
    });
  });
});
