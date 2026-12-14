import { renderHook } from '@testing-library/react';

import { useUnitEditorRoutingStats } from '@/components/customizer/UnitEditorWithRoutingStats';
import { useEquipmentRegistry } from '@/hooks/useEquipmentRegistry';
import { createNewUnitStore } from '@/stores/useUnitStore';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import { TechBase } from '@/types/enums';
import { EquipmentCategory } from '@/types/equipment';

jest.mock('@/hooks/useEquipmentRegistry', () => ({
  useEquipmentRegistry: jest.fn(() => ({ isReady: true })),
}));
let mockHeatThrows = false;

jest.mock('@/services/construction/CalculationService', () => ({
  getCalculationService: () => ({
    calculateBattleValue: () => 2000,
    calculateHeatProfile: () => {
      if (mockHeatThrows) {
        throw new Error('Equipment registry is not ready');
      }
      return {
        heatGenerated: 29,
        heatDissipated: 10,
        netHeat: 19,
        alphaStrikeHeat: 27,
        movementHeat: 2,
        movementMode: 'running',
      };
    },
  }),
}));

beforeEach(() => {
  mockHeatThrows = false;
  jest.mocked(useEquipmentRegistry).mockReturnValue({
    status: 'ready',
    isReady: true,
    recheckReady: jest.fn(),
    error: null,
    retry: jest.fn(),
  });
});

function input(configuration = MechConfiguration.BIPED) {
  const state = createNewUnitStore({
    name: 'Stats unit',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  }).getState();
  return {
    ...state,
    configuration,
    unitName: state.name,
    validation: { status: 'valid' as const, errorCount: 0, warningCount: 0 },
  };
}

test.each([
  [MechConfiguration.BIPED, 78, 31],
  [MechConfiguration.QUAD, 66, 31],
  [MechConfiguration.TRIPOD, 84, 35],
] as const)(
  'header and mobile totals follow %s configuration',
  (configuration, total, fixed) => {
    const values = input(configuration);
    const { result } = renderHook(() => useUnitEditorRoutingStats(values));
    expect(result.current.unitStats.criticalSlotsTotal).toBe(total);
    expect(result.current.mobileLoadoutStats.slotsMax).toBe(total);
    expect(result.current.unitStats.criticalSlotsUsed).toBe(fixed);
  },
);

test('slot counts separate placed slots from the slots unplaced items still need', () => {
  const values = input();
  const unplaced = {
    instanceId: 'ppc-1',
    equipmentId: 'ppc',
    name: 'PPC',
    category: EquipmentCategory.ENERGY_WEAPON,
    weight: 7,
    criticalSlots: 3,
    heat: 10,
    techBase: TechBase.INNER_SPHERE,
    isRearMounted: false,
    isRemovable: true,
    isOmniPodMounted: false,
  };
  const { result } = renderHook(() =>
    useUnitEditorRoutingStats({ ...values, equipment: [unplaced] }),
  );
  const stats = result.current.unitStats;
  expect(stats.criticalSlotsUsed).toBe(31 + 3);
  expect(stats.criticalSlotsPending).toBe(3);
  expect(stats.unplacedItemCount).toBe(1);
  expect(stats.criticalSlotsPlaced).toBe(31);
});

test('cold-loaded definitions refresh BV and heat without a unit edit', () => {
  const values = input();
  jest.mocked(useEquipmentRegistry).mockReturnValue({
    status: 'loading',
    isReady: false,
    recheckReady: jest.fn(),
    error: null,
    retry: jest.fn(),
  });
  const { result, rerender } = renderHook(() =>
    useUnitEditorRoutingStats(values),
  );
  expect(result.current.unitStats.battleValue).toBeUndefined();
  expect(result.current.unitStats.heatGenerated).toBeUndefined();
  expect(result.current.unitStats.equipmentDataUnavailable).toBe(true);
  expect(result.current.mobileLoadoutStats.battleValue).toBeUndefined();
  expect(result.current.mobileLoadoutStats.heatGenerated).toBeUndefined();
  expect(result.current.mobileLoadoutStats.equipmentDataUnavailable).toBe(true);
  jest.mocked(useEquipmentRegistry).mockReturnValue({
    status: 'ready',
    isReady: true,
    recheckReady: jest.fn(),
    error: null,
    retry: jest.fn(),
  });
  rerender();
  expect(result.current.unitStats.battleValue).toBe(2000);
  expect(result.current.unitStats.heatGenerated).toBe(29);
  expect(result.current.unitStats.equipmentDataUnavailable).toBe(false);
  expect(result.current.unitStats.heatGeneration).toMatchObject({
    alphaStrikeHeat: 27,
    movementHeat: 2,
    movementMode: 'running',
  });
});

test('failed registry surfaces unavailable error state instead of zero BV or heat', () => {
  const values = input();
  jest.mocked(useEquipmentRegistry).mockReturnValue({
    status: 'failed',
    isReady: false,
    recheckReady: jest.fn(),
    error: new Error("Can't load equipment data: weapons/energy-ppc.json"),
    retry: jest.fn(),
  });
  const { result } = renderHook(() => useUnitEditorRoutingStats(values));
  expect(result.current.unitStats.battleValue).toBeUndefined();
  expect(result.current.unitStats.heatGenerated).toBeUndefined();
  expect(result.current.unitStats.equipmentDataUnavailable).toBe(true);
  expect(result.current.unitStats.equipmentDataError).toContain(
    'weapons/energy-ppc.json',
  );
});

test('a heat calculation that throws while the registry is ready shows unavailable, not 0', () => {
  mockHeatThrows = true;
  const values = input();
  const { result } = renderHook(() => useUnitEditorRoutingStats(values));
  expect(result.current.unitStats.heatGenerated).toBeUndefined();
  expect(result.current.unitStats.heatGeneration).toBeUndefined();
  expect(result.current.unitStats.equipmentDataUnavailable).toBe(true);
  expect(result.current.mobileLoadoutStats.heatGenerated).toBeUndefined();
  expect(result.current.mobileLoadoutStats.equipmentDataUnavailable).toBe(true);
});

// MegaMek 48fcb2f64 TestMek.java:192-196. At 55 t, ceil(15%) - ceil(10%) = 9 - 6.
test('changing only the LAM type updates both weight displays', () => {
  const base = { ...input(MechConfiguration.LAM), tonnage: 55 };
  const { result, rerender } = renderHook(useUnitEditorRoutingStats, {
    initialProps: { ...base, lamType: 'Standard' },
  });
  const initial = result.current.unitStats.weightUsed;
  rerender({ ...base, lamType: 'Bimodal' });
  expect(result.current.unitStats.weightUsed).toBe(initial + 3);
  expect(result.current.mobileLoadoutStats.weightUsed).toBe(initial + 3);
});

// Local contract: past two decimal places in tons must not surface as problems;
// sum raw ingredients first without pre-quantizing or mutating source items.
test('applies 0.01 t precision once after summing raw structural and equipment weights', () => {
  const base = input();
  const makeItem = (instanceId: string, weight: number) => ({
    instanceId,
    equipmentId: 'micro-sensor',
    name: 'Micro Sensor',
    category: EquipmentCategory.ELECTRONICS,
    weight,
    criticalSlots: 1,
    heat: 0,
    techBase: TechBase.INNER_SPHERE,
    isRearMounted: false,
    isRemovable: true,
    isOmniPodMounted: false,
  });

  const { result: baseResult } = renderHook(() =>
    useUnitEditorRoutingStats(base),
  );
  const gapToFull =
    base.tonnage - baseResult.current.calculations.totalStructuralWeight;

  // Sub-0.01 t drift past exact tonnage does not surface as negative remaining.
  const noiseItems = [makeItem('fill', gapToFull), makeItem('noise', 0.004)];
  const { result: noiseResult } = renderHook(() =>
    useUnitEditorRoutingStats({ ...base, equipment: noiseItems }),
  );
  expect(noiseResult.current.unitStats.weightUsed).toBe(50);
  expect(noiseResult.current.unitStats.weightRemaining).toBe(0);
  expect(Object.is(noiseResult.current.unitStats.weightRemaining, -0)).toBe(
    false,
  );
  expect(noiseResult.current.mobileLoadoutStats.weightUsed).toBe(50);
  expect(noiseResult.current.calculations.installedMass).toMatchObject({
    exact:
      baseResult.current.calculations.totalStructuralWeight +
      (gapToFull + 0.004),
    verifierRounded: 50.5,
    payload: gapToFull + 0.004,
  });
  expect(noiseResult.current.equipmentWeight).toBe(gapToFull + 0.004);
  // Raw item weights stay unmutated.
  expect(noiseItems[1].weight).toBe(0.004);

  // Two 0.004 t ingredients sum to 0.008 t -> rounds to 0.01 t overweight (no ingredient quantization).
  const combinedItems = [
    makeItem('fill', gapToFull),
    makeItem('part-a', 0.004),
    makeItem('part-b', 0.004),
  ];
  const { result: combinedResult } = renderHook(() =>
    useUnitEditorRoutingStats({ ...base, equipment: combinedItems }),
  );
  expect(combinedResult.current.unitStats.weightUsed).toBe(50.01);
  expect(combinedResult.current.unitStats.weightRemaining).toBe(-0.01);
  expect(combinedResult.current.mobileLoadoutStats.weightUsed).toBe(50.01);
});
