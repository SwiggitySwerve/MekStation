/**
 * Direct tests for `buildVehicleUnitObject` support-vehicle armor/BAR projection
 * across live BV, record-sheet extraction, templated SVG binding, and skeleton
 * SVG rendering.
 *
 * Pinned Java authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `BLKFile.java:484-532` (`loadSVArmor` patchwork, explicit rating, absent rating)
 *   - `SupportTank.java:58-86`, `SupportVTOL.java:55-83`, `LargeSupportTank.java:59`
 *     (`barRating` zero-initialized array; `hasBARArmor` checks `F_SUPPORT_VEE_BAR_ARMOR`)
 *   - `Entity.java:15450-15460` (`getBARRating` = 10, `hasBARArmor` = false on Tank/VTOL)
 *   - `ArmorType.java:669-692,920-950,1837-2056` (`F_SUPPORT_VEE_BAR_ARMOR` only on BAR 2-10)
 *   - `BVCalculator.java:365-435,1489-1510` (armor BV scales by `getBARRating(loc) / 10.0`)
 * - `megameklab` `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `PrintEntity.java:618-661,766-768`, `SVGMassPrinter.java:2321-2333`
 *     (support vehicles with `hasBARArmor(0)` print `"BAR: " + getBARRating(0)`;
 *      non-BAR armor and patchwork print material name / `"Patchwork"` without `"BAR:"`)
 */

import { extractVehicleData } from '@/services/printing/recordsheet/dataExtractors.vehicle';
import { bindVehicle } from '@/services/printing/svgRecordSheetRenderer/vehicle/bindings';
import { renderVehicleSVG } from '@/services/printing/svgRecordSheetRenderer/vehicleRenderer';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import {
  mapToVehicleState,
  UnsupportedVehicleConfigurationError,
} from '@/services/units/unitLoaderService/vehicleMapping';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { TechBase } from '@/types/enums/TechBase';
import { VehicleRecordSheetDataSchema } from '@/types/printing/RecordSheetSchemas';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  createDefaultVehicleState,
  createEmptyVehicleArmorAllocation,
  createEmptyVTOLArmorAllocation,
  type VehicleState,
} from '@/unit-editor/vehicleState';
import { computeVehicleBVFromState } from '@/utils/construction/vehicle/vehicleBVAdapter';

import {
  buildVehicleUnitObject,
  type VehicleUnitObjectInput,
} from '../buildVehicleUnitObject';

function makeSupportInput(overrides: Partial<VehicleState> = {}): VehicleState {
  const base = createDefaultVehicleState({
    id: 'sv-armor-bar-test',
    name: 'Test Support',
    tonnage: 20,
    techBase: TechBase.INNER_SPHERE,
    motionType: GroundMotionType.TRACKED,
    unitType: UnitType.SUPPORT_VEHICLE,
  });
  return {
    ...base,
    year: 3100,
    cruiseMP: 4,
    flankMP: 6,
    armorAllocation: {
      ...createEmptyVehicleArmorAllocation(),
      Front: 100,
    },
    ...overrides,
  };
}

function projectSheet(input: VehicleUnitObjectInput) {
  const unit = buildVehicleUnitObject(input);
  const data = extractVehicleData(unit);
  const parsed = VehicleRecordSheetDataSchema.parse(data);
  const bindings = bindVehicle(parsed);
  const svg = renderVehicleSVG(parsed);
  return { unit, data: parsed, bindings, svg };
}

describe('buildVehicleUnitObject — support vehicle BAR material vs protection', () => {
  it('preserves BAR: 0 on sheet and 0 armor BV when BAR support vehicle has no protection rating (SupportTank & SupportVTOL)', () => {
    const tankState = makeSupportInput({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: true,
      barMaterialRating: 2,
      barRating: null,
    });
    const tank = projectSheet(tankState);
    const tankBv = computeVehicleBVFromState(tankState);

    expect(tankBv.armorBV).toBe(0);
    expect(tank.unit.battleValue).toBe(tankBv.final);
    expect(tank.unit.barRating).toBe(0);
    expect(tank.data.barRating).toBe(0);
    expect(tank.bindings.texts.armorType).toBe('BAR: 0');
    expect(tank.svg).toContain('BAR: 0');

    const vtolState = makeSupportInput({
      motionType: GroundMotionType.VTOL,
      armorAllocation: {
        ...createEmptyVTOLArmorAllocation(),
        Front: 60,
        Rotor: 2,
      },
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: true,
      barMaterialRating: 4,
      barRating: null,
    });
    const vtol = projectSheet(vtolState);
    const vtolBv = computeVehicleBVFromState(vtolState);

    expect(vtolBv.armorBV).toBe(0);
    expect(vtol.unit.battleValue).toBe(vtolBv.final);
    expect(vtol.unit.barRating).toBe(0);
    expect(vtol.data.barRating).toBe(0);
    expect(vtol.bindings.texts.armorType).toBe('BAR: 0');
    expect(vtol.svg).toContain('BAR: 0');
  });

  it('uses protection rating rather than installed BAR material rating for split BAR support vehicles', () => {
    const bar2Prot7 = makeSupportInput({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: true,
      barMaterialRating: 2,
      barRating: 7,
    });
    const bar10Prot7 = makeSupportInput({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: true,
      barMaterialRating: 10,
      barRating: 7,
    });
    const bar2Prot5 = makeSupportInput({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: true,
      barMaterialRating: 2,
      barRating: 5,
    });

    const p27 = projectSheet(bar2Prot7);
    const p107 = projectSheet(bar10Prot7);
    const p25 = projectSheet(bar2Prot5);

    const bv27 = computeVehicleBVFromState(bar2Prot7);
    const bv25 = computeVehicleBVFromState(bar2Prot5);

    expect(bv27.armorBV).toBe(175); // 100 * 2.5 * 1.0 * (7 / 10)
    expect(bv25.armorBV).toBe(125); // 100 * 2.5 * 1.0 * (5 / 10)
    expect(p27.unit.battleValue).toBe(bv27.final);
    expect(p107.unit.battleValue).toBe(bv27.final);
    expect(p25.unit.battleValue).toBe(bv25.final);

    // PrintEntity.java:619-621 prints getBARRating(0) (protection), never material.
    expect(p27.data.barRating).toBe(7);
    expect(p27.bindings.texts.armorType).toBe('BAR: 7');
    expect(p27.svg).toContain('BAR: 7');

    expect(p107.data.barRating).toBe(7);
    expect(p107.bindings.texts.armorType).toBe('BAR: 7');

    expect(p25.data.barRating).toBe(5);
    expect(p25.bindings.texts.armorType).toBe('BAR: 5');
  });

  it('preserves Commercial + BAR 8 protection in live BV while printing Commercial (not BAR: 8) on the sheet', () => {
    const commercialBar8 = makeSupportInput({
      armorType: ArmorTypeEnum.COMMERCIAL,
      usesBarArmor: false,
      barRating: 8,
    });
    const commercialBar5 = makeSupportInput({
      armorType: ArmorTypeEnum.COMMERCIAL,
      usesBarArmor: false,
      barRating: 5,
    });

    const p8 = projectSheet(commercialBar8);
    const p5 = projectSheet(commercialBar5);
    const bv8 = computeVehicleBVFromState(commercialBar8);
    const bv5 = computeVehicleBVFromState(commercialBar5);

    // BVCalculator.java:429-434,1489-1498: Commercial mult 1.0 * BAR / 10.
    expect(bv8.armorBV).toBe(200);
    expect(bv5.armorBV).toBe(125);
    expect(p8.unit.battleValue).toBe(bv8.final);
    expect(p8.unit.battleValue).toBeGreaterThan(p5.unit.battleValue!);

    // SupportTank.java:84-86 + ArmorType.java:669-692 + PrintEntity.java:619-628:
    // Commercial lacks F_SUPPORT_VEE_BAR_ARMOR, so sheet prints Commercial without BAR:.
    expect(p8.unit.barRating).toBeUndefined();
    expect(p8.data.barRating).toBeUndefined();
    expect(p8.bindings.texts.armorType).toBe('Commercial');
    expect(p8.svg).toContain('ARMOR (Commercial)');
    expect(p8.svg).not.toContain('BAR: 8');
  });

  it('preserves Hardened + BAR 7 protection in live BV while printing Hardened (not BAR: 7) on the sheet', () => {
    const hardenedBar7 = makeSupportInput({
      armorType: ArmorTypeEnum.HARDENED,
      usesBarArmor: false,
      barRating: 7,
    });
    const hardenedBar10 = makeSupportInput({
      armorType: ArmorTypeEnum.HARDENED,
      usesBarArmor: false,
      barRating: 10,
    });
    const standardBar7 = makeSupportInput({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: false,
      barRating: 7,
    });

    const pH7 = projectSheet(hardenedBar7);
    const pH10 = projectSheet(hardenedBar10);
    const pS7 = projectSheet(standardBar7);
    const bvH7 = computeVehicleBVFromState(hardenedBar7);

    // BVCalculator.java:429-434,1491: Hardened mult 2.0 * BAR 7 / 10 = 350 armor BV.
    expect(bvH7.armorBV).toBe(350);
    expect(pH7.unit.battleValue).toBe(bvH7.final);
    expect(pH7.unit.battleValue).toBeGreaterThan(pS7.unit.battleValue!);
    expect(pH7.unit.battleValue).toBeLessThan(pH10.unit.battleValue!);

    // SupportTank.java:84-86 + ArmorType.java:920-950 + PrintEntity.java:619-628:
    // Hardened lacks F_SUPPORT_VEE_BAR_ARMOR, so sheet prints Hardened without BAR:.
    expect(pH7.unit.barRating).toBeUndefined();
    expect(pH7.data.barRating).toBeUndefined();
    expect(pH7.bindings.texts.armorType).toBe('Hardened');
    expect(pH7.svg).toContain('ARMOR (Hardened)');
    expect(pH7.svg).not.toContain('BAR: 7');
  });

  it('keeps non-BAR support vehicle with no protection rating at 0 armor BV and plain armor type', () => {
    const state = makeSupportInput({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: false,
      barRating: null,
    });
    const result = projectSheet(state);
    const bv = computeVehicleBVFromState(state);

    expect(bv.armorBV).toBe(0);
    expect(result.unit.battleValue).toBe(bv.final);
    expect(result.unit.barRating).toBeUndefined();
    expect(result.data.barRating).toBeUndefined();
    expect(result.bindings.texts.armorType).toBe('Standard');
    expect(result.svg).not.toContain('BAR:');
  });

  it('never emits a sheet BAR rating for combat vehicles or combat VTOLs even if usesBarArmor is set', () => {
    const combatTank = {
      ...createDefaultVehicleState({
        id: 'cv-stray-bar',
        name: 'Combat Tank',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        motionType: GroundMotionType.TRACKED,
        unitType: UnitType.VEHICLE,
      }),
      armorType: ArmorTypeEnum.STANDARD,
      armorAllocation: { ...createEmptyVehicleArmorAllocation(), Front: 40 },
      usesBarArmor: true,
      barRating: 6,
    };
    const combatVtol = {
      ...createDefaultVehicleState({
        id: 'vtol-stray-bar',
        name: 'Combat VTOL',
        tonnage: 30,
        techBase: TechBase.INNER_SPHERE,
        motionType: GroundMotionType.VTOL,
        unitType: UnitType.VTOL,
      }),
      armorType: ArmorTypeEnum.COMMERCIAL,
      armorAllocation: {
        ...createEmptyVTOLArmorAllocation(),
        Front: 20,
        Rotor: 2,
      },
      usesBarArmor: true,
      barRating: 5,
    };

    const tankResult = projectSheet(combatTank);
    const vtolResult = projectSheet(combatVtol);

    expect(tankResult.unit.barRating).toBeUndefined();
    expect(tankResult.data.barRating).toBeUndefined();
    expect(tankResult.bindings.texts.armorType).toBe('Standard');
    expect(tankResult.svg).not.toContain('BAR:');

    expect(vtolResult.unit.barRating).toBeUndefined();
    expect(vtolResult.data.barRating).toBeUndefined();
    expect(vtolResult.bindings.texts.armorType).toBe('Commercial');
    expect(vtolResult.svg).not.toContain('BAR:');
  });

  it('prints Patchwork (never BAR: <rating>) when armorType is Patchwork even with stale usesBarArmor', () => {
    const patchworkInput = {
      ...makeSupportInput({
        armorType: ArmorTypeEnum.PATCHWORK,
        usesBarArmor: true,
        barRating: 7,
      }),
      armorTypeByLocation: {
        Front: 'hardened',
        Left: 'standard',
        Right: 'standard',
        Rear: 'standard',
        Turret: 'standard',
        'Turret 2': 'standard',
        Body: 'standard',
      },
      barRatingByLocation: {
        Front: 10,
        Left: 5,
        Right: 5,
        Rear: 5,
        Turret: 10,
        'Turret 2': 10,
        Body: 10,
      },
    };

    const result = projectSheet(patchworkInput);
    const bv = computeVehicleBVFromState(patchworkInput);

    // Front 100 Hardened BAR 10 -> 100 * 2.0 * (10/10) * 2.5 = 500 armor BV.
    expect(bv.armorBV).toBe(500);
    expect(result.unit.battleValue).toBe(bv.final);
    expect(result.unit.barRating).toBeUndefined();
    expect(result.data.barRating).toBeUndefined();
    expect(result.bindings.texts.armorType).toBe('Patchwork');
    expect(result.svg).toContain('ARMOR (Patchwork)');
    expect(result.svg).not.toContain('BAR: 7');
  });
});

function makeSupportBlk(armorLines: readonly string[]): string {
  return [
    '<BlockVersion>',
    '1',
    '</BlockVersion>',
    '<Version>',
    'MAM0',
    '</Version>',
    '<UnitType>',
    'SupportTank',
    '</UnitType>',
    '<Name>',
    'Audit Carrier',
    '</Name>',
    '<Model>',
    'Mk I',
    '</Model>',
    '<year>',
    '3100',
    '</year>',
    '<type>',
    'IS Level 2',
    '</type>',
    '<motion_type>',
    'Tracked',
    '</motion_type>',
    '<Tonnage>',
    '20',
    '</Tonnage>',
    '<cruiseMP>',
    '4',
    '</cruiseMP>',
    '<engine_type>',
    '0',
    '</engine_type>',
    ...armorLines,
    '<armor>',
    '100',
    '0',
    '0',
    '0',
    '</armor>',
    '<structural_tech_rating>',
    '3',
    '</structural_tech_rating>',
    '<armor_tech_rating>',
    '3',
    '</armor_tech_rating>',
  ].join('\n');
}

describe('buildVehicleUnitObject — BLK import to record-sheet parity', () => {
  it.each([
    {
      label: 'BAR 2 material with no protection rating',
      armorLines: ['<armor_type>', '43', '</armor_type>'],
      expectedUsesBar: true,
      expectedMaterial: 2,
      expectedProtection: null,
      expectedSheetBar: 0,
      expectedArmorTypeText: 'BAR: 0',
      expectedArmorBV: 0,
    },
    {
      label: 'BAR 2 material with split BAR 7 protection',
      armorLines: [
        '<armor_type>',
        '43',
        '</armor_type>',
        '<barrating>',
        '7',
        '</barrating>',
      ],
      expectedUsesBar: true,
      expectedMaterial: 2,
      expectedProtection: 7,
      expectedSheetBar: 7,
      expectedArmorTypeText: 'BAR: 7',
      expectedArmorBV: 175,
    },
    {
      label: 'Commercial armor with explicit BAR 8 protection',
      armorLines: [
        '<armor_type>',
        '10',
        '</armor_type>',
        '<barrating>',
        '8',
        '</barrating>',
      ],
      expectedUsesBar: false,
      expectedMaterial: undefined,
      expectedProtection: 8,
      expectedSheetBar: undefined,
      expectedArmorTypeText: 'Commercial',
      expectedArmorBV: 200,
    },
    {
      label: 'Hardened armor with explicit BAR 7 protection',
      armorLines: [
        '<armor_type>',
        '4',
        '</armor_type>',
        '<barrating>',
        '7',
        '</barrating>',
      ],
      expectedUsesBar: false,
      expectedMaterial: undefined,
      expectedProtection: 7,
      expectedSheetBar: undefined,
      expectedArmorTypeText: 'Hardened',
      expectedArmorBV: 350,
    },
    {
      label: 'Standard armor with no protection rating',
      armorLines: ['<armor_type>', '0', '</armor_type>'],
      expectedUsesBar: false,
      expectedMaterial: undefined,
      expectedProtection: null,
      expectedSheetBar: undefined,
      expectedArmorTypeText: 'Standard',
      expectedArmorBV: 0,
    },
  ])(
    'projects $label from BLK through mapToVehicleState to sheet and live BV',
    async ({
      armorLines,
      expectedUsesBar,
      expectedMaterial,
      expectedProtection,
      expectedSheetBar,
      expectedArmorTypeText,
      expectedArmorBV,
    }) => {
      const imported = await importBLKDefinition(makeSupportBlk(armorLines));
      if (!imported.success) {
        throw new Error(`BLK import failed: ${imported.error.message}`);
      }
      const state = mapToVehicleState(imported.data.definition);
      expect(state.usesBarArmor).toBe(expectedUsesBar);
      expect(state.barMaterialRating).toBe(expectedMaterial);
      expect(state.barRating).toBe(expectedProtection);

      const bv = computeVehicleBVFromState(state);
      expect(bv.armorBV).toBe(expectedArmorBV);

      const sheet = projectSheet(state);
      expect(sheet.unit.battleValue).toBe(bv.final);
      expect(sheet.unit.barRating).toBe(expectedSheetBar);
      expect(sheet.data.barRating).toBe(expectedSheetBar);
      expect(sheet.bindings.texts.armorType).toBe(expectedArmorTypeText);
    },
  );

  it('refuses patchwork support vehicle BLK at the ground editor mapping boundary', async () => {
    const patchworkBlk = makeSupportBlk([
      '<armor_type>',
      '7',
      '</armor_type>',
      '<Front_armor_type>',
      '4',
      '</Front_armor_type>',
      '<Front_armor_tech>',
      '1',
      '</Front_armor_tech>',
      '<Right_barrating>',
      '5',
      '</Right_barrating>',
      '<Left_barrating>',
      '5',
      '</Left_barrating>',
      '<Rear_barrating>',
      '5',
      '</Rear_barrating>',
    ]);
    const imported = await importBLKDefinition(patchworkBlk);
    if (!imported.success) {
      throw new Error(`Patchwork BLK import failed: ${imported.error.message}`);
    }
    expect(() => mapToVehicleState(imported.data.definition)).toThrow(
      UnsupportedVehicleConfigurationError,
    );
  });
});
