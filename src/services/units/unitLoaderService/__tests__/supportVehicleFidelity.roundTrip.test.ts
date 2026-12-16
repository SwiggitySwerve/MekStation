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

import type { VehicleState } from '@/stores/vehicleState';

import { exportVehicleUnit } from '@/services/conversion/BlkExportVehicle';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { SupportVehicleUnitHandler } from '@/services/units/handlers/SupportVehicleUnitHandler';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { createVehicleStore } from '@/stores/useVehicleStore';
import {
  clearAllVehicleStores,
  createVehicleFromFullState,
  duplicateVehicle,
  hydrateOrCreateVehicle,
} from '@/stores/vehicleStoreRegistry';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import {
  EngineType,
  VehicleOnlyEngineType,
} from '@/types/construction/EngineType';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { projectEditorVehicleSourceRuleInput } from '@/utils/construction/vehicle/editorSourceRules';
import { computeSupportVehicleWeight } from '@/utils/construction/vehicle/supportWeight';
import { computeVehicleWeightBreakdown } from '@/utils/construction/vehicle/weightComposition';
import { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

import supportValidityFixtures from '../../handlers/__tests__/fixtures/support-handler-validity.pinned-sources.json';
import { mapToVehicleState } from '../vehicleMapping';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

function findPinnedBlk(suffix: string): string {
  const row = supportValidityFixtures.rows.find((entry) =>
    entry.path.endsWith(suffix),
  );
  if (!row) throw new Error(`Missing pinned support BLK fixture: ${suffix}`);
  return row.content;
}

function readCanonicalVehicle(fileName: string): Record<string, unknown> {
  return JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/vehicles', fileName),
      'utf8',
    ),
  ) as Record<string, unknown>;
}

/** @spec openspec/specs/vehicle-unit-system/spec.md */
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

async function importBlkSuccess(sourceText: string) {
  const result = await importBLKDefinition(sourceText);
  if (!result.success) {
    throw new Error(
      `Expected BLK import success: ${result.error.message} (${result.error.validationErrors?.join('; ') ?? ''})`,
    );
  }
  return result.data.definition;
}

function saveAsJson(state: VehicleState, id: string): Record<string, unknown> {
  return JSON.parse(
    JSON.stringify(
      serializeCustomVehicleState(state, {
        id,
        chassis: state.chassis,
        variant: state.model,
        era: Era.DARK_AGE,
      }),
    ),
  ) as Record<string, unknown>;
}

function resolveCatalog(id: string, isAmmo?: boolean) {
  return getEquipmentLookupService().getMountedById(id, isAmmo === true);
}

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

afterEach(() => {
  clearAllVehicleStores(true);
  localStorage.clear();
});

// MegaMek 48fcb2f64 BLKFile.java:484-532, TestSupportVehicle.java:630-639.
// The Outrider installs six BAR 2 tech B points at 25 kg each. Its location
// protection can change without buying a different material.
describe('support vehicle armor identity across edit and interchange', () => {
  it.each([7, null])(
    'retains BAR 2 material with protection %p',
    async (protection) => {
      const source = findPinnedBlk('/Outrider.blk').replace(
        /<barrating>\s*2\s*<\/barrating>/,
        protection === null ? '' : '<barrating>\n7\n</barrating>',
      );
      const definition = await importBlkSuccess(source);
      const state = mapToVehicleState(definition);
      expect(state.armorTonnage).toBe(0.15);
      expect(state).toMatchObject({
        usesBarArmor: true,
        barMaterialRating: 2,
        barRating: protection,
      });
      expect(projectEditorVehicleSourceRuleInput(state)).toMatchObject({
        armorType: 43,
        barRating: protection ?? 0,
      });
      const store = createVehicleFromFullState(state);
      store.getState().setFuelTonnage(0.1);
      expect(duplicateVehicle(state.id)!.getState().barMaterialRating).toBe(2);
      const draft = JSON.parse(
        localStorage.getItem('megamek-vehicle-' + state.id)!,
      );
      expect(draft.state.barMaterialRating).toBe(2);
      const saved = saveAsJson(store.getState(), 'material-round-trip');
      expect(saved.armor).toEqual(definition.armor);
      const reopened = mapToVehicleState(saved);
      expect(reopened.barRating).toBe(protection);
      expect(reopened.barMaterialRating).toBe(2);
      expect(reopened.armorTonnage).toBe(0.15);

      const document = new BlkParserService().parse(source);
      if (!document.success) throw new Error('Outrider source did not parse');
      const handler = new SupportVehicleUnitHandler().parse(
        document.data.document,
      );
      if (!handler.success) throw new Error('Outrider unit did not load');
      expect(computeSupportVehicleWeight(handler.data.unit).armor).toBe(0.15);
      for (const unit of [handler.data.unit, reopened]) {
        const exported = exportVehicleUnit(unit);
        expect(exported.errors).toEqual([]);
        expect(exported.content).toContain('<armor_type>\n43\n</armor_type>');
        if (protection === null)
          expect(exported.content).not.toContain('<barrating>');
        else expect(exported.content).toContain('<barrating>\n7\n</barrating>');
        const imported = await importBlkSuccess(exported.content!);
        expect(imported.armor).toEqual(definition.armor);
        expect(mapToVehicleState(imported).armorTonnage).toBe(0.15);
      }
      store.getState().setArmorType(ArmorTypeEnum.COMMERCIAL);
      expect(store.getState().barMaterialRating).toBeUndefined();
      expect(
        saveAsJson(store.getState(), 'commercial').armor,
      ).not.toHaveProperty('barMaterialRating');
    },
  );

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
  it('preserves HoverPod fuelTonnage, transporters/controls, BAR/tech ratings, and live edit deltas across BLK, canonical, duplicate, draft, library save, and BLK reopen', async () => {
    const hoverPodBlk = findPinnedBlk('Hover/Hoverpod.blk');
    const blkDef = await importBlkSuccess(hoverPodBlk);
    const blkState = mapToVehicleState(blkDef);
    const canonicalState = mapToVehicleState(
      readCanonicalVehicle('HoverPod.json'),
    );

    // Pinned BLK and canonical catalog load agree numerically.
    expect(blkState.fuelTonnage).toBe(0.052);
    expect(canonicalState.fuelTonnage).toBe(0.052);
    expect(blkState.transporters).toEqual([
      'cargobay:0.04:1:1::-1:0',
      'standardseats:1.0:0:-1::-1:0',
    ]);
    expect(canonicalState.transporters).toEqual(blkState.transporters);
    expect(blkState.usesBarArmor).toBe(true);
    expect(blkState.barRating).toBe(2);
    expect(blkState.structuralTechRating).toBe(2);
    expect(blkState.engineTechRating).toBe(2);
    expect(blkState.armorTechRating).toBe(2);

    const before = computeVehicleWeightBreakdown(blkState, resolveCatalog);
    expect(before.isComplete).toBe(true);
    expect(before.fuel).toBe(0.052);
    expect(before.controls).toBe(0.075);
    expect(before.carryingSpace).toBe(0.04);

    // Independent handler reference agrees on every component.
    const source = new BlkParserService().parse(hoverPodBlk);
    if (!source.success) throw new Error('Cannot parse Hoverpod source');
    const handlerUnit = new SupportVehicleUnitHandler().parse(
      source.data.document,
    );
    if (!handlerUnit.success) throw new Error('Cannot load Hoverpod source');
    const referenceWeight = computeSupportVehicleWeight(handlerUnit.data.unit);
    expect(before.structure).toBe(referenceWeight.structure);
    expect(before.engine).toBe(referenceWeight.engine);
    expect(before.armor).toBe(referenceWeight.armor);
    expect(before.controls).toBe(referenceWeight.controls);
    expect(before.carryingSpace).toBe(referenceWeight.carryingSpace);
    expect(before.fuel).toBe(referenceWeight.fuel);
    expect(before.exact).toBeCloseTo(referenceWeight.exact, 12);
    expect(before.exact).toBeCloseTo(0.246, 12);
    expect(before.remaining).toBe(0.004);

    const canonicalBreakdown = computeVehicleWeightBreakdown(
      canonicalState,
      resolveCatalog,
    );
    expect(canonicalBreakdown.exact).toBeCloseTo(before.exact!, 12);
    expect(canonicalBreakdown.fuel).toBe(0.052);
    expect(canonicalBreakdown.controls).toBe(0.075);
    expect(canonicalBreakdown.carryingSpace).toBe(0.04);

    // Live edits: +0.01 t fuel, +0.01 t cargo, +0.025 t pillion seat controls.
    const registeredStore = createVehicleFromFullState(blkState);
    registeredStore.getState().setFuelTonnage(0.062);
    registeredStore
      .getState()
      .setTransporters([
        'cargobay:0.05:1:1::-1:0',
        'standardseats:1.0:0:-1::-1:0',
        'pillionseats:1.0:0:-1::-1:0',
      ]);

    const editedState = registeredStore.getState();
    const after = computeVehicleWeightBreakdown(editedState, resolveCatalog);
    expect(after.isComplete).toBe(true);
    expect(after.fuel).toBe(0.062);
    expect(after.controls).toBe(0.1);
    expect(after.carryingSpace).toBe(0.05);
    expect(after.exact! - before.exact!).toBeCloseTo(0.045, 12);
    // 246 kg + 45 kg on a 250 kg design (MegaMek 48fcb2f64,
    // RoundWeight.java:92-96 and TestSupportVehicle.java:773-775).
    expect(after.exact).toBeCloseTo(0.291, 12);
    expect(after.remaining).toBe(-0.041);

    // 1. Duplicate preserves fuel, transporters, BAR/tech ratings without array aliasing.
    const duplicatedStore = duplicateVehicle(editedState.id);
    expect(duplicatedStore).not.toBeNull();
    const duplicated = duplicatedStore!.getState();
    expect(duplicated.fuelTonnage).toBe(0.062);
    expect(duplicated.transporters).toEqual(editedState.transporters);
    expect(duplicated.transporters).not.toBe(editedState.transporters);
    expect(duplicated.usesBarArmor).toBe(true);
    expect(duplicated.barRating).toBe(2);
    expect(duplicated.structuralTechRating).toBe(2);
    expect(duplicated.engineTechRating).toBe(2);
    expect(duplicated.armorTechRating).toBe(2);
    const dupBreakdown = computeVehicleWeightBreakdown(
      duplicated,
      resolveCatalog,
    );
    expect(dupBreakdown.exact).toBeCloseTo(after.exact!, 12);
    expect(dupBreakdown.controls).toBe(0.1);
    expect(dupBreakdown.carryingSpace).toBe(0.05);
    expect(dupBreakdown.fuel).toBe(0.062);

    // 2. Draft persistence + hydrate restores fuelTonnage and transporters.
    const rawDraft = localStorage.getItem(`megamek-vehicle-${editedState.id}`);
    expect(rawDraft).not.toBeNull();
    const parsedDraft = JSON.parse(rawDraft!) as {
      state: Record<string, unknown>;
    };
    expect(parsedDraft.state.fuelTonnage).toBe(0.062);
    expect(parsedDraft.state.transporters).toEqual(editedState.transporters);
    clearAllVehicleStores(false);
    const hydrated = hydrateOrCreateVehicle(editedState.id, {
      name: 'Fallback',
      tonnage: 0.25,
      techBase: TechBase.INNER_SPHERE,
      unitType: UnitType.SUPPORT_VEHICLE,
    }).getState();
    expect(hydrated.fuelTonnage).toBe(0.062);
    expect(hydrated.transporters).toEqual(editedState.transporters);
    expect(
      computeVehicleWeightBreakdown(hydrated, resolveCatalog).exact,
    ).toBeCloseTo(after.exact!, 12);

    // 3. Library save -> reopen -> second save preserves edited fuel & transporters.
    const savedOnce = saveAsJson(editedState, 'hoverpod-edited-1');
    expect(savedOnce.fuel).toBe(0.062);
    expect(savedOnce.transporters).toEqual(editedState.transporters);
    const reopenedOnce = mapToVehicleState(savedOnce);
    expect(reopenedOnce.fuelTonnage).toBe(0.062);
    expect(reopenedOnce.transporters).toEqual(editedState.transporters);
    expect(
      computeVehicleWeightBreakdown(reopenedOnce, resolveCatalog).exact,
    ).toBeCloseTo(after.exact!, 12);
    const savedTwice = saveAsJson(reopenedOnce, 'hoverpod-edited-2');
    expect(savedTwice.fuel).toBe(0.062);
    expect(savedTwice.transporters).toEqual(editedState.transporters);

    // 4. BLK export -> BLK reopen preserves edited fuel, transporters, BAR/tech ratings, and mass.
    const exported = exportVehicleUnit(editedState);
    expect(exported.success).toBe(true);
    expect(exported.content).toContain('<fuel>\n0.062\n</fuel>');
    expect(exported.content).toContain('pillionseats:1.0:0:-1::-1:0');
    const reopenedBlkDef = await importBlkSuccess(exported.content!);
    const reopenedBlkState = mapToVehicleState(reopenedBlkDef);
    expect(reopenedBlkState.fuelTonnage).toBe(0.062);
    expect(reopenedBlkState.transporters).toEqual(editedState.transporters);
    expect(reopenedBlkState.barRating).toBe(2);
    expect(reopenedBlkState.structuralTechRating).toBe(2);
    expect(reopenedBlkState.engineTechRating).toBe(2);
    expect(reopenedBlkState.armorTechRating).toBe(2);
    const reopenedBlkBreakdown = computeVehicleWeightBreakdown(
      reopenedBlkState,
      resolveCatalog,
    );
    expect(reopenedBlkBreakdown.exact).toBeCloseTo(after.exact!, 12);
    expect(reopenedBlkBreakdown.fuel).toBe(0.062);
    expect(reopenedBlkBreakdown.controls).toBe(0.1);
    expect(reopenedBlkBreakdown.carryingSpace).toBe(0.05);
  });

  it('distinguishes explicit zero fuel from omitted fuel across BLK, canonical, duplicate, draft, library save, and BLK reopen', async () => {
    // Explicit zero fuel: Hector Road Train Trailer Module (Liquid) has <fuel>0.0</fuel>.
    const hectorBlk = findPinnedBlk(
      'Hector Road Train Trailer Module (Liquid).blk',
    );
    const hectorDef = await importBlkSuccess(hectorBlk);
    expect(hectorDef.fuel).toBe(0);
    const hectorState = mapToVehicleState(hectorDef);
    expect(hectorState.fuelTonnage).toBe(0);
    expect(hectorState.engineType).toBe(VehicleOnlyEngineType.NONE);

    const hectorBefore = computeVehicleWeightBreakdown(
      hectorState,
      resolveCatalog,
    );
    expect(hectorBefore.fuel).toBe(0);
    expect(hectorBefore.controls).toBe(0);
    expect(hectorBefore.carryingSpace).toBeCloseTo(60.5 / 0.91, 10);

    const hectorStore = createVehicleFromFullState(hectorState);
    const hectorDup = duplicateVehicle(hectorState.id)!.getState();
    expect(hectorDup.fuelTonnage).toBe(0);
    expect(hectorDup.transporters).toEqual(['LiquidCargoBay:60.5:4:1::-1:0']);
    expect(hectorDup.barRating).toBe(3);

    hectorStore.getState().markModified();
    const hectorDraft = JSON.parse(
      localStorage.getItem(`megamek-vehicle-${hectorState.id}`)!,
    ) as { state: Record<string, unknown> };
    expect(hectorDraft.state.fuelTonnage).toBe(0);
    clearAllVehicleStores(false);
    const hectorHydrated = hydrateOrCreateVehicle(hectorState.id, {
      name: 'Fallback',
      tonnage: 80,
      techBase: TechBase.INNER_SPHERE,
      unitType: UnitType.SUPPORT_VEHICLE,
    }).getState();
    expect(hectorHydrated.fuelTonnage).toBe(0);

    const hectorSaved = saveAsJson(hectorState, 'hector-zero-fuel');
    expect(Object.hasOwn(hectorSaved, 'fuel')).toBe(true);
    expect(hectorSaved.fuel).toBe(0);
    expect(mapToVehicleState(hectorSaved).fuelTonnage).toBe(0);

    const hectorExport = exportVehicleUnit(hectorState);
    expect(hectorExport.success).toBe(true);
    expect(hectorExport.content).toContain('<fuel>\n0\n</fuel>');
    const hectorReopened = mapToVehicleState(
      await importBlkSuccess(hectorExport.content!),
    );
    expect(hectorReopened.fuelTonnage).toBe(0);

    // Live edit from explicit 0 to 1.5 t increases exact mass by +1.5 t.
    const editableStore = createVehicleStore(hectorState);
    editableStore.getState().setFuelTonnage(1.5);
    const hectorAfter = computeVehicleWeightBreakdown(
      editableStore.getState(),
      resolveCatalog,
    );
    expect(hectorAfter.fuel).toBe(1.5);
    expect(hectorAfter.exact! - hectorBefore.exact!).toBeCloseTo(1.5, 12);

    // Omitted fuel: remove <fuel> tag completely -> stays omitted everywhere.
    const noFuelBlk = hectorBlk.replace(/<fuel>[\s\S]*?<\/fuel>\s*/i, '');
    const noFuelDef = await importBlkSuccess(noFuelBlk);
    expect(Object.hasOwn(noFuelDef, 'fuel')).toBe(false);
    const noFuelState = mapToVehicleState(noFuelDef);
    expect(noFuelState.fuelTonnage).toBeUndefined();
    expect(
      Object.hasOwn(
        computeVehicleWeightBreakdown(noFuelState, resolveCatalog),
        'fuel',
      ),
    ).toBe(false);

    const noFuelStore = createVehicleFromFullState(noFuelState);
    const noFuelDup = duplicateVehicle(noFuelState.id)!.getState();
    expect(noFuelDup.fuelTonnage).toBeUndefined();

    noFuelStore.getState().markModified();
    const noFuelDraft = JSON.parse(
      localStorage.getItem(`megamek-vehicle-${noFuelState.id}`)!,
    ) as { state: Record<string, unknown> };
    expect(Object.hasOwn(noFuelDraft.state, 'fuelTonnage')).toBe(false);

    const noFuelSaved = saveAsJson(noFuelState, 'hector-no-fuel');
    expect(Object.hasOwn(noFuelSaved, 'fuel')).toBe(false);
    expect(mapToVehicleState(noFuelSaved).fuelTonnage).toBeUndefined();

    const noFuelExport = exportVehicleUnit(noFuelState);
    expect(noFuelExport.success).toBe(true);
    expect(noFuelExport.content).not.toContain('<fuel>');
    const noFuelReopened = mapToVehicleState(
      await importBlkSuccess(noFuelExport.content!),
    );
    expect(noFuelReopened.fuelTonnage).toBeUndefined();
  });

  it('preserves typed chassis support mass facts (explicit zero allowances, tech rating A=0, LargeSupport isSuperheavy, and SupportVTOL non-dual turret)', async () => {
    const omniSupportBlk = [
      '<BlockVersion>\n1\n</BlockVersion>',
      '<Version>\nMAM0\n</Version>',
      '<UnitType>\nLargeSupportTank\n</UnitType>',
      '<Name>\nOmni Support Rig\n</Name>',
      '<Model>\nPrime\n</Model>',
      '<year>\n3075\n</year>',
      '<type>\nIS Level 2\n</type>',
      '<motion_type>\nHover\n</motion_type>',
      '<Tonnage>\n80\n</Tonnage>',
      '<cruiseMP>\n4\n</cruiseMP>',
      '<engine_type>\n0\n</engine_type>',
      '<fuel>\n0\n</fuel>',
      '<armor_type>\n43\n</armor_type>',
      '<barrating>\n2\n</barrating>',
      '<structural_tech_rating>\n0\n</structural_tech_rating>',
      '<engine_tech_rating>\n0\n</engine_tech_rating>',
      '<armor_tech_rating>\n0\n</armor_tech_rating>',
      '<armor>\n10\n8\n8\n8\n8\n6\n4\n2\n</armor>',
      '<Body Equipment>\nOmniChassisMod\n</Body Equipment>',
      '<transporters>\nstandardseats:2.0:0:-1::-1:0\ncargobay:10.0:1:1::-1:0\n</transporters>',
      '<omni>\n1\n</omni>',
      '<baseChassisTurretWeight>\n0\n</baseChassisTurretWeight>',
      '<baseChassisTurret2Weight>\n0.5\n</baseChassisTurret2Weight>',
      '<baseChassisSponsonPintleWeight>\n0\n</baseChassisSponsonPintleWeight>',
    ].join('\n');

    const importedDef = await importBlkSuccess(omniSupportBlk);
    expect(importedDef).toMatchObject({
      isOmni: true,
      fuel: 0,
      structuralTechRating: 0,
      engineTechRating: 0,
      armorTechRating: 0,
      baseChassisTurretWeight: 0,
      baseChassisTurret2Weight: 0.5,
      baseChassisSponsonPintleWeight: 0,
    });

    const state = mapToVehicleState(importedDef);
    expect(state).toMatchObject({
      unitType: UnitType.SUPPORT_VEHICLE,
      motionType: GroundMotionType.HOVER,
      isOmni: true,
      isSuperheavy: true, // 80 t Hover > 50 t medium hover limit -> LargeSupportTank
      usesBarArmor: true,
      barRating: 2,
      structuralTechRating: 0,
      engineTechRating: 0,
      armorTechRating: 0,
      fuelTonnage: 0,
      baseChassisTurretWeight: 0,
      baseChassisSecondaryTurretWeight: 0.5,
      baseChassisSponsonPintleWeight: 0,
    });
    expect(state.turret?.type).toBe(TurretType.DUAL);
    expect(state.secondaryTurret).not.toBeNull();

    // Duplicate preserves all typed chassis mass facts including explicit zeros and isSuperheavy.
    const regStore = createVehicleFromFullState(state);
    const dup = duplicateVehicle(state.id)!.getState();
    expect(dup).toMatchObject({
      isOmni: true,
      isSuperheavy: true,
      usesBarArmor: true,
      barRating: 2,
      structuralTechRating: 0,
      engineTechRating: 0,
      armorTechRating: 0,
      fuelTonnage: 0,
      baseChassisTurretWeight: 0,
      baseChassisSecondaryTurretWeight: 0.5,
      baseChassisSponsonPintleWeight: 0,
      transporters: state.transporters,
    });

    // Draft persistence retains baseChassisSponsonPintleWeight = 0 and fuelTonnage = 0.
    regStore.getState().markModified();
    const draft = JSON.parse(
      localStorage.getItem(`megamek-vehicle-${state.id}`)!,
    ) as { state: Record<string, unknown> };
    expect(draft.state.baseChassisSponsonPintleWeight).toBe(0);
    expect(draft.state.fuelTonnage).toBe(0);
    clearAllVehicleStores(false);
    const hydrated = hydrateOrCreateVehicle(state.id, {
      name: 'Fallback',
      tonnage: 80,
      techBase: TechBase.INNER_SPHERE,
      motionType: GroundMotionType.HOVER,
      unitType: UnitType.SUPPORT_VEHICLE,
    }).getState();
    expect(hydrated.baseChassisSponsonPintleWeight).toBe(0);
    expect(hydrated.fuelTonnage).toBe(0);
    expect(hydrated.isSuperheavy).toBe(true);

    // Library save -> reopen preserves every explicit zero.
    const saved = saveAsJson(state, 'omni-support-rig');
    expect(saved).toMatchObject({
      fuel: 0,
      structuralTechRating: 0,
      engineTechRating: 0,
      armorTechRating: 0,
      baseChassisTurretWeight: 0,
      baseChassisTurret2Weight: 0.5,
      baseChassisSponsonPintleWeight: 0,
    });
    const reopenedSaved = mapToVehicleState(saved);
    expect(reopenedSaved).toMatchObject({
      fuelTonnage: 0,
      structuralTechRating: 0,
      engineTechRating: 0,
      armorTechRating: 0,
      baseChassisTurretWeight: 0,
      baseChassisSecondaryTurretWeight: 0.5,
      baseChassisSponsonPintleWeight: 0,
      isSuperheavy: true,
    });

    // BLK export -> BLK reopen preserves every explicit zero and LargeSupportTank type.
    const exported = exportVehicleUnit(state);
    expect(exported.success).toBe(true);
    expect(exported.content).toContain(
      '<UnitType>\nLargeSupportTank\n</UnitType>',
    );
    expect(exported.content).toContain('<fuel>\n0\n</fuel>');
    expect(exported.content).toContain(
      '<structural_tech_rating>\n0\n</structural_tech_rating>',
    );
    expect(exported.content).toContain(
      '<baseChassisTurretWeight>\n0\n</baseChassisTurretWeight>',
    );
    expect(exported.content).toContain(
      '<baseChassisTurret2Weight>\n0.5\n</baseChassisTurret2Weight>',
    );
    expect(exported.content).toContain(
      '<baseChassisSponsonPintleWeight>\n0\n</baseChassisSponsonPintleWeight>',
    );
    const reopenedBlk = mapToVehicleState(
      await importBlkSuccess(exported.content!),
    );
    expect(reopenedBlk).toMatchObject({
      fuelTonnage: 0,
      structuralTechRating: 0,
      engineTechRating: 0,
      armorTechRating: 0,
      baseChassisTurretWeight: 0,
      baseChassisSecondaryTurretWeight: 0.5,
      baseChassisSponsonPintleWeight: 0,
      isSuperheavy: true,
    });

    // SupportVTOL never materializes baseChassisTurret2Weight (BLKSupportVTOLFile.java:125,170-176).
    const vtolDef = readCanonicalVehicle(
      'Apple-Churchill Surveillance VTOL.json',
    );
    const vtolState = mapToVehicleState({
      ...vtolDef,
      isOmni: true,
      baseChassisTurretWeight: 0,
      baseChassisTurret2Weight: 1.5,
    });
    expect(vtolState.fuelTonnage).toBe(0.5);
    expect(vtolState.baseChassisTurretWeight).toBe(0);
    expect(vtolState.baseChassisSecondaryTurretWeight).toBeUndefined();
  });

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

  it('distinguishes omitted transporters from explicit empty transporters across load, duplicate, draft, and library save', () => {
    const base = readCanonicalVehicle('HoverPod.json');
    const { transporters: _omitted, ...withoutTransporters } = base;

    const omittedState = mapToVehicleState(withoutTransporters);
    expect(omittedState.transporters).toBeUndefined();
    const omittedStore = createVehicleFromFullState(omittedState);
    expect(
      duplicateVehicle(omittedState.id)!.getState().transporters,
    ).toBeUndefined();
    omittedStore.getState().markModified();
    const omittedDraft = JSON.parse(
      localStorage.getItem(`megamek-vehicle-${omittedState.id}`)!,
    ) as { state: Record<string, unknown> };
    expect(Object.hasOwn(omittedDraft.state, 'transporters')).toBe(false);
    const omittedSaved = saveAsJson(omittedState, 'sv-omitted-transporters');
    expect(Object.hasOwn(omittedSaved, 'transporters')).toBe(false);

    const emptyState = mapToVehicleState({
      ...withoutTransporters,
      transporters: [],
    });
    expect(emptyState.transporters).toEqual([]);
    const emptyStore = createVehicleFromFullState(emptyState);
    const emptyDup = duplicateVehicle(emptyState.id)!.getState();
    expect(emptyDup.transporters).toEqual([]);
    expect(emptyDup.transporters).not.toBe(emptyState.transporters);
    emptyStore.getState().markModified();
    const emptyDraft = JSON.parse(
      localStorage.getItem(`megamek-vehicle-${emptyState.id}`)!,
    ) as { state: Record<string, unknown> };
    expect(emptyDraft.state.transporters).toEqual([]);
    const emptySaved = saveAsJson(emptyState, 'sv-empty-transporters');
    expect(emptySaved.transporters).toEqual([]);
    expect(mapToVehicleState(emptySaved).transporters).toEqual([]);
    const emptyExport = exportVehicleUnit(emptyState);
    expect(emptyExport.success).toBe(true);
    expect(emptyExport.content).not.toContain('<transporters>');
  });
});
