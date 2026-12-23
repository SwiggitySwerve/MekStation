/**
 * Support vehicle fidelity across BLK import, canonical load, live store edits,
 * duplication, draft persistence, library save/reopen, and BLK export/reopen.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`) and `mm-data`
 * (`50f7efef0c9f775b0258f8283525ed4f906e1985`):
 * - `BLKSupportTankFile.java:89,96-98,141-152,174-188`
 * - `BLKSupportVTOLFile.java:89,96-98,125,139-150,170-195`
 * - `BLKLargeSupportTankFile.java:89,96-98,144-155,176-194`
 * - `BLKTankFile.java:217-250`, `BLKVTOLFile.java:180-195` (no `<fuel>` tag)
 * - `BLKFile.java:858-878,1272-1305` (transporters, base-chassis allowances, fuel)
 * - `TestSupportVehicle.java:773-774,798-804,818-834` (fuel + quarters controls)
 * - `TestEntity.java:1995-2003` (carrying space excludes quarters)
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import type { VehicleState } from '@/unit-editor/vehicleState';

import { exportVehicleUnit } from '@/services/conversion/BlkExportVehicle';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { SupportVehicleUnitHandler } from '@/services/units/handlers/SupportVehicleUnitHandler';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { EngineType } from '@/types/construction/EngineType';
import { Era } from '@/types/temporal/Era';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { projectEditorVehicleSourceRuleInput } from '@/utils/construction/vehicle/editorSourceRules';
import { computeSupportVehicleWeight } from '@/utils/construction/vehicle/supportWeight';
import { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

import { mapToVehicleState } from '../vehicleMapping';
import {
  findPinnedBlk,
  readCanonicalVehicle,
  importBlkSuccess,
  saveAsJson,
} from './supportVehicleFidelity.roundTrip.test-helpers';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

it('reopens a saved railcar from the current chassis facts despite an older cached hull flag', () => {
  const vehicle = mapToVehicleState(
    readCanonicalVehicle('Flatbed Railcar.json'),
  );
  const saved = serializeCustomVehicleState(vehicle, {
    id: vehicle.id,
    chassis: vehicle.chassis,
    variant: vehicle.model,
    era: Era.RENAISSANCE,
  });
  const restored = mapToVehicleState({
    ...saved,
    vehicleEditor: { ...saved.vehicleEditor, isSuperheavy: true },
  });
  expect(restored).toMatchObject({
    motionType: GroundMotionType.RAIL,
    isSuperheavy: false,
    armorAllocation: vehicle.armorAllocation,
  });
});

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

// MegaMek 48fcb2f64 BLKFile.java:484-532, TestSupportVehicle.java:630-639.
// The Outrider installs six BAR 2 tech B points at 25 kg each. Its location
// protection can change without buying a different material.
describe('support vehicle armor identity across edit and interchange', () => {
  it('keeps legacy equal-rating saves sparse and rejects missing or malformed material', () => {
    const legacy = readCanonicalVehicle('Outrider.json');
    const state = mapToVehicleState(legacy);
    expect(state.armorTonnage).toBe(0.15);
    expect(saveAsJson(state, 'legacy').armor).toEqual(legacy.armor);
    const missing = {
      ...legacy,
      armor: { ...(legacy.armor as object), barRating: undefined },
    };
    expect(() => mapToVehicleState(missing)).toThrow(/BAR material/i);
    const malformed = { ...state, barMaterialRating: 11 };
    expect(exportVehicleUnit(malformed).success).toBe(false);
    expect(() => saveAsJson(malformed, 'bad')).toThrow();
  });

  // BLKFile.java:508-525 vs :1950-1958. The support loader ignores the
  // legacy tag even if the generic BLK parser populated document.armorTech.
  it.each(['2', 'Clan'])(
    'ignores legacy armor_tech=%s on support vehicles',
    async (legacy) => {
      const source = findPinnedBlk('/Outrider.blk')
        .replace(/<armor_type>\s*43/, '<armor_type>\n1')
        .replace(
          /<armor_tech_level>[\s\S]*?<\/armor_tech_level>/,
          '<armor_tech>\n' + legacy + '\n</armor_tech>',
        );
      const parsed = new BlkParserService().parse(source);
      if (!parsed.success) throw new Error('Outrider source did not parse');
      const result = new SupportVehicleUnitHandler().parse(
        parsed.data.document,
      );
      if (!result.success) throw new Error('Outrider unit did not load');
      expect(result.data.unit.armorTechLevel).toBeUndefined();
      const definition = await importBlkSuccess(source);
      expect(definition.componentTechBases?.armor).toBeUndefined();
      expect(mapToVehicleState(definition)).toMatchObject({
        armorType: ArmorTypeEnum.FERRO_FIBROUS_IS,
        armorTonnage: 0.335,
      });
    },
  );

  it('rejects malformed explicit armor_tech_level even with a valid legacy tag', async () => {
    const source = findPinnedBlk('/Outrider.blk')
      .replace(/<armor_type>\s*43/, '<armor_type>\n1')
      .replace(
        /<armor_tech_level>\s*1/,
        '<armor_tech>\n2\n</armor_tech>\n<armor_tech_level>\nbad',
      );
    const parsed = new BlkParserService().parse(source);
    if (!parsed.success) throw new Error('Outrider source did not parse');
    const handler = new SupportVehicleUnitHandler();
    const result = handler.parse(parsed.data.document);
    if (!result.success) throw new Error('Outrider unit did not load');
    expect(result.data.unit.armorSourceError).toMatch(/armor_tech_level/);
    expect(computeSupportVehicleWeight(result.data.unit).armor).toBeNaN();
    expect(() => handler.calculateBV(result.data.unit)).toThrow(
      /armor_tech_level/,
    );
    expect((await importBLKDefinition(source)).success).toBe(false);
  });

  // MegaMek 48fcb2f64 ArmorType.java:834-849,895-915 pairs the
  // Reactive and Reflective variants under the same numeric BLK code.
  it.each([
    ['IS Level 2', 2, 2, 'CLAN', ArmorTypeEnum.REACTIVE_CLAN],
    ['IS Level 2', 3, 2, 'CLAN', ArmorTypeEnum.REFLECTIVE_CLAN],
    ['Clan Level 2', 2, 1, 'INNER_SPHERE', ArmorTypeEnum.REACTIVE],
    ['Clan Level 2', 3, 1, 'INNER_SPHERE', ArmorTypeEnum.REFLECTIVE],
  ] as const)(
    'preserves %s material %s with opposite side %s',
    async (type, code, level, side, armorType) => {
      const source = findPinnedBlk('/Outrider.blk')
        .replace('IS Level 2', type)
        .replace(/<armor_type>\s*43/, '<armor_type>\n' + code)
        .replace(/<armor_tech_level>\s*1/, '<armor_tech_level>\n' + level);
      const def = await importBlkSuccess(source);
      const state = mapToVehicleState(def);
      expect(state.armorType).toBe(armorType);
      expect(def.componentTechBases?.armor).toBe(side);
      const saved = saveAsJson(state, 'paired-armor');
      expect(saved.componentTechBases).toMatchObject({ armor: side });
      const reopened = mapToVehicleState(saved);
      expect(reopened.armorType).toBe(armorType);
      const exported = exportVehicleUnit(reopened);
      expect(exported.content).toContain(
        '<armor_tech_level>\n' + level + '\n</armor_tech_level>',
      );
      expect(
        mapToVehicleState(await importBlkSuccess(exported.content!)).armorType,
      ).toBe(armorType);
    },
  );

  // ArmorType.java:96-101, TechConstants.java:55-75,394-399. A Clan armor
  // level on an IS chassis must select the Clan material on every reopen.
  it.each([
    ['IS Level 2', 2, 'CLAN', ArmorTypeEnum.FERRO_FIBROUS_CLAN, 0.313],
    ['Clan Level 2', 1, 'INNER_SPHERE', ArmorTypeEnum.FERRO_FIBROUS_IS, 0.335],
  ] as const)(
    'keeps opposite-side armor on %s',
    async (chassis, level, side, armorType, tons) => {
      const source = findPinnedBlk('/Outrider.blk')
        .replace('IS Level 2', chassis)
        .replace(/<armor_type>\s*43/, '<armor_type>\n1')
        .replace(/<armor_tech_level>\s*1/, '<armor_tech_level>\n' + level);
      const definition = await importBlkSuccess(source);
      expect(definition.componentTechBases?.armor).toBe(side);
      const state = mapToVehicleState(definition);
      expect(state.armorType).toBe(armorType);
      expect(state.armorTonnage).toBe(tons);
      expect(state.barRating).toBe(2);
      expect(state.usesBarArmor).toBe(false);
      expect(projectEditorVehicleSourceRuleInput(state)).toMatchObject({
        armorType: 1,
        armorTechLevel: level,
      });
      const saved = saveAsJson(state, 'opposite-side');
      expect(saved.componentTechBases).toMatchObject({ armor: side });
      const reopened = mapToVehicleState(saved);
      expect(reopened.armorType).toBe(armorType);
      const exported = exportVehicleUnit(reopened);
      expect(exported.content).toContain(
        '<armor_tech_level>\n' + level + '\n</armor_tech_level>',
      );
      const imported = await importBlkSuccess(exported.content!);
      expect(mapToVehicleState(imported).armorTonnage).toBe(tons);
    },
  );
});

describe('support vehicle fuel, transporters/controls, and typed chassis mass fidelity', () => {
  it('ignores fuel on combat vehicles and fails closed on invalid support fuel in BLK import, library save, and BLK export', async () => {
    // Combat Tank with stray <fuel> does not receive fuelTonnage or emit fuel (BLKTankFile.java).
    const combatTankBlk = [
      '<BlockVersion>\n1\n</BlockVersion>',
      '<Version>\nMAM0\n</Version>',
      '<UnitType>\nTank\n</UnitType>',
      '<Name>\nCombat Stray Fuel\n</Name>',
      '<Model>\nCF-1\n</Model>',
      '<year>\n3050\n</year>',
      '<type>\nIS Level 2\n</type>',
      '<motion_type>\nTracked\n</motion_type>',
      '<Tonnage>\n50\n</Tonnage>',
      '<cruiseMP>\n4\n</cruiseMP>',
      '<engine_type>\n0\n</engine_type>',
      '<fuel>\n3.5\n</fuel>',
      '<armor_type>\n0\n</armor_type>',
      '<armor>\n20\n16\n16\n12\n</armor>',
    ].join('\n');
    const tankDef = await importBlkSuccess(combatTankBlk);
    expect(Object.hasOwn(tankDef, 'fuel')).toBe(false);
    const tankState = mapToVehicleState({ ...tankDef, fuel: 3.5 });
    expect(tankState.fuelTonnage).toBeUndefined();
    const tankSaved = saveAsJson(
      { ...tankState, fuelTonnage: 3.5 },
      'combat-no-fuel',
    );
    expect(Object.hasOwn(tankSaved, 'fuel')).toBe(false);
    const tankExport = exportVehicleUnit({ ...tankState, fuelTonnage: 3.5 });
    expect(tankExport.success).toBe(true);
    expect(tankExport.content).not.toContain('<fuel>');

    // Malformed / negative support vehicle <fuel> fails closed on BLK import.
    const hoverPodBlk = findPinnedBlk('Hover/Hoverpod.blk');
    for (const badFuel of ['-0.5', 'not-a-number']) {
      const badBlk = hoverPodBlk.replace(
        /<fuel>[\s\S]*?<\/fuel>/i,
        `<fuel>\n${badFuel}\n</fuel>`,
      );
      const imported = await importBLKDefinition(badBlk);
      expect(imported.success).toBe(false);
    }

    // Invalid fuelTonnage fails closed on BLK export and library save.
    const validSv = mapToVehicleState(readCanonicalVehicle('HoverPod.json'));
    for (const badFuel of [-0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const invalidState: VehicleState = {
        ...validSv,
        armorType: ArmorTypeEnum.STANDARD,
        engineType: EngineType.ICE,
        fuelTonnage: badFuel,
      };
      const exportResult = exportVehicleUnit(invalidState);
      expect(exportResult.success).toBe(false);
      expect(() =>
        serializeCustomVehicleState(invalidState, {
          id: 'bad-fuel-save',
          chassis: invalidState.chassis,
          variant: invalidState.model,
          era: Era.DARK_AGE,
        }),
      ).toThrow();
    }
  });
});
