import { renderHook } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { UnitData } from '@/utils/construction/validate-bv-types';

import { buildBattleMechPreviewProjection } from '@/components/customizer/preview/recordSheetPreview.logic';
import { buildEditableMech } from '@/components/customizer/tabs/PreviewTab.builders';
import { useUnitCalculations } from '@/hooks/useUnitCalculations';
import { getCalculationService } from '@/services/construction/CalculationService';
import {
  buildEditableMechProjectionInput,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  loadDefinition,
  serveCatalogFromDisk,
  load,
} from '@/services/units/__tests__/UnitLoaderService.ammunition.test-helpers';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { initializeUnitValidationRules } from '@/services/validation/initializeUnitValidation';
import { MissingAmmunitionRule } from '@/services/validation/rules/equipment/MissingAmmunitionRule';
import { validateUnit } from '@/services/validation/UnitValidationOrchestrator';
import { Era, RulesLevel, TechBase } from '@/types/enums';
import { EquipmentCategory } from '@/types/equipment';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { IValidatableUnit } from '@/types/validation/UnitValidationInterfaces';
import { calculateUnitBV } from '@/utils/construction/mechBV/calculator';
import { countEquipmentSlots } from '@/utils/construction/slotOperations/placement';
import { getEquipmentPayloadWeight } from '@/utils/equipment/equipmentWeightAccounting';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentLookupService().initialize();
  await getEquipmentRegistry().initialize();
  initializeUnitValidationRules();
});

it('loads Danielle at 100 tons with four placed bins and no missing-ammunition warning', () => {
  const state = new UnitLoaderService().mapToUnitState(loadDefinition(), true);
  const ammo = state.equipment.filter(
    (item) => item.category === EquipmentCategory.AMMUNITION,
  );
  expect(ammo.map((bin) => bin.equipmentId).sort()).toEqual([
    'ac-20-ammo',
    'ac-20-ammo',
    'ammo-lrm-20',
    'ammo-lrm-20',
  ]);
  expect(ammo.every((bin) => bin.weight === 1 && bin.slots?.length === 1)).toBe(
    true,
  );
  const { result } = renderHook(() =>
    useUnitCalculations(
      state.tonnage,
      state,
      state.armorTonnage,
      state.configuration,
    ),
  );
  expect(
    result.current.totalStructuralWeight +
      getEquipmentPayloadWeight(state.equipment),
  ).toBe(100);
  expect(state.equipment).toHaveLength(22);
  expect(
    result.current.totalSystemSlots + countEquipmentSlots(state.equipment),
  ).toBe(66);
  const withoutAmmo = {
    ...state,
    equipment: state.equipment.filter(
      (item) => item.category !== EquipmentCategory.AMMUNITION,
    ),
  };
  expect(
    result.current.totalStructuralWeight +
      getEquipmentPayloadWeight(withoutAmmo.equipment),
  ).toBe(96);
  const bv = (unit: typeof state) =>
    getCalculationService().calculateBattleValue(
      projectEditableMech(
        buildEditableMechProjectionInput(unit),
        result.current.walkMP,
        'editor',
      ),
    );
  expect(bv(withoutAmmo)).toBe(1958);
  // The shared BV owner includes the four unprotected explosive bins.
  expect(bv(state)).toBe(1976);
  const validationInput: IValidatableUnit = {
    id: state.id,
    name: 'Atlas AS7-D (Danielle)',
    unitType: UnitType.BATTLEMECH,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    introductionYear: 3028,
    era: Era.LATE_SUCCESSION_WARS,
    weight: 100,
    cost: 0,
    battleValue: 0,
    mountedEquipment: state.equipment,
    equipmentCatalog: getEquipmentLookupService().getAllEquipment(),
  };
  const resultValidation = validateUnit(validationInput);
  expect(
    resultValidation.results.find(
      (result) => result.ruleId === MissingAmmunitionRule.id,
    )?.warnings,
  ).toEqual([]);
  expect(
    validateUnit({
      ...validationInput,
      mountedEquipment: withoutAmmo.equipment,
    }).results.find((result) => result.ruleId === MissingAmmunitionRule.id)
      ?.warnings,
  ).toHaveLength(2);
});

jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { list: async () => [], getById: jest.fn() },
}));

describe('BattleMech BV source parity', () => {
  beforeAll(() => {
    serveCatalogFromDisk();
  });

  const service = getCalculationService();

  it.each([
    'commando-com-1a',
    'commando-com-1ak',
    'wasp-wsp-1',
    'firebee-frb-1e-wam-b',
    'trooper-tp-1r',
    'pathfinder-pff-2',
    'pathfinder-pff-2t',
  ])(
    '%s primitive movement agrees across editor projections and gate',
    async (id) => {
      const state = await load(id);
      const raw: UnitData = JSON.parse(JSON.stringify(state.bvContext?.source));
      const preview = buildBattleMechPreviewProjection(state);
      const { result } = renderHook(() =>
        useUnitCalculations(state.tonnage, state),
      );
      expect(preview.walkMP).toBe(raw.movement.walk);
      expect(result.current.walkMP).toBe(raw.movement.walk);
      expect(preview.battleValue).toBe(calculateUnitBV(raw, id).bv);
      // CalculationService owns the primitive rule; a caller's plain walk MP must not matter.
      const plainWalk = Math.floor(state.engineRating / state.tonnage);
      expect(
        service.calculateBattleValue(buildEditableMech(state, plainWalk)),
      ).toBe(calculateUnitBV(raw, id).bv);
    },
  );

  it('rounds primitive effective ratings upward at the editor boundary', async () => {
    const loaded = await load('commando-com-1a');
    const state = { ...loaded, engineRating: 115 };
    expect(buildBattleMechPreviewProjection(state).walkMP).toBe(4);
    const { result } = renderHook(() =>
      useUnitCalculations(state.tonnage, state),
    );
    expect(result.current.walkMP).toBe(4);
  });

  // Pinned Java MekBVCalculator; both aggregates are checked before rounding.
  it.each([
    ['urbanmech-lam-s-um-1xla', 1899, 696.75, 1301.7375],
    ['urbanmech-lam-um-a07', 802, 494.25, 308.07],
    ['phoenix-hawk-lam-mk-i-phx-hk1', 1942, 751.2, 1191],
    ['phoenix-hawk-lam-mk-i-phx-hk1r', 1858, 799.2, 1059],
    ['phoenix-hawk-lam-phx-hk1rb', 1800, 783.2, 1017],
    ['phoenix-hawk-lam-phx-hk2', 1555, 727.2, 828],
    ['phoenix-hawk-lam-phx-hk2m', 1465, 703.2, 762],
    ['pwwka-s-pw-1lam', 1668, 538.05, 1217.76],
    ['screamer-lam-scr-1x-lam', 1475, 742.4, 732.72],
    ['shadow-hawk-lam-shd-x1', 828, 512.2, 316.22],
    ['shadow-hawk-lam-shd-x2', 994, 562.8, 431.55],
    ['stinger-lam-mk-i-stg-a1', 846, 495.55, 350.88],
    ['stinger-lam-stg-a10', 881, 495.55, 385.28],
    ['stinger-lam-stg-a5', 1073, 495.55, 577.92],
    ['waneta-s-wn-1lam', 2198, 694.4, 1619.2],
    ['waneta-s-wn-2lam', 2760, 839.8, 2065.5],
    ['wasp-lam-mk-i-wsp-100', 489, 282.4, 206.4],
    ['wasp-lam-mk-i-wsp-100a', 909, 378.4, 531],
    ['wasp-lam-mk-i-wsp-100b', 876, 540, 336],
    ['wasp-lam-wsp-105', 814, 470.05, 344],
    ['wasp-lam-wsp-105m', 907, 470.05, 436.88],
    ['wasp-lam-wsp-110', 639, 381.2, 258],
    ['yurei-s-yr-1lam', 2106, 704.8, 1512],
  ] as const)(
    '%s LAM agrees with pinned Java',
    async (id, total, defensive, offensive) => {
      const loaded = await load(id);
      const context = loaded.bvContext;
      if (!context) throw new Error('Fixture needs source context');
      const source = {
        ...context.source,
        lamType: id.startsWith('shadow-hawk') ? 'Bimodal' : 'Standard',
      };
      const state = { ...loaded, bvContext: { ...context, source } };
      const raw: UnitData = JSON.parse(JSON.stringify(source));
      const result = calculateUnitBV(raw, id);
      expect(result.breakdown?.defensiveBV).toBeCloseTo(defensive, 7);
      expect(result.breakdown?.offensiveBV).toBeCloseTo(offensive, 7);
      expect(result.bv).toBe(total);
      expect(buildBattleMechPreviewProjection(state).battleValue).toBe(total);
    },
  );
});
