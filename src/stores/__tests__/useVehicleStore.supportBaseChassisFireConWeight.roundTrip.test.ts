/**
 * Support vehicle `baseChassisFireConWeight` end-to-end fidelity across:
 * BLK import -> vehicle loader -> store -> live mounted weight -> duplicate ->
 * draft persistence -> custom serializer -> BLK export -> BLK reopen.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`) and `mm-data`
 * (`50f7efef0c9f775b0258f8283525ed4f906e1985`):
 * - `Entity.java:344,17897-17908` (`baseChassisFireConWeight` default 0.0, getter/setter)
 * - `BLKSupportTankFile.java:186-188` (loads `baseChassisFireConWeight`)
 * - `BLKSupportVTOLFile.java:193-195` (loads `baseChassisFireConWeight`, no 2nd turret)
 * - `BLKLargeSupportTankFile.java:192-194` (loads `baseChassisFireConWeight`)
 * - `BLKTankFile.java:240-255`, `BLKVTOLFile.java:175-196` (never load `baseChassisFireConWeight`)
 * - `MiscType.java:706-724` (positive `baseChassisFireConWeight` wins; 0/absent falls back to 5%/10% weapon weight)
 * - `BLKFile.java:1285-1287` (writes `baseChassisFireConWeight` for Omni support vehicles)
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import type { VehicleState } from '@/unit-editor/vehicleState';

import { exportVehicleUnit } from '@/services/conversion/BlkExportVehicle';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { createSupportRegistryMass } from '@/services/units/handlers/supportRegistryMass';
import { SupportVehicleUnitHandler } from '@/services/units/handlers/SupportVehicleUnitHandler';
import {
  findPinnedSmallSupport,
  readCanonicalVehicle,
  importBlkSuccess,
  saveAsJson,
  resolveCatalog,
} from '@/services/units/unitLoaderService/__tests__/supportBaseChassisFireConWeight.roundTrip.test-helpers';
import { createVehicleSession } from '@/services/units/unitLoaderService/createVehicleSession';
import {
  mapToVehicleState,
  normalizeVehicleConfiguration,
} from '@/services/units/unitLoaderService/vehicleMapping';
import {
  clearAllVehicleStores,
  createVehicleFromFullState,
  duplicateVehicle,
  hydrateOrCreateVehicle,
} from '@/stores/vehicleStoreRegistry';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { computeVehicleMountedWeightFigures } from '@/utils/construction/vehicle/mountedWeight';
import { computeSupportVehicleWeight } from '@/utils/construction/vehicle/supportWeight';
import { computeVehicleWeightBreakdown } from '@/utils/construction/vehicle/weightComposition';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

afterEach(() => {
  clearAllVehicleStores(true);
  localStorage.clear();
});

describe('support vehicle baseChassisFireConWeight end-to-end fidelity', () => {
  it.each([
    [
      'Boreas Cavalry Hovercraft A.blk',
      'Boreas Cavalry Hovercraft A.json',
      0.01,
      0.004,
    ],
    [
      'Boreas Cavalry Hovercraft Prime.blk',
      'Boreas Cavalry Hovercraft (Prime).json',
      0.01,
      0,
    ],
  ] as const)(
    'matches pinned MegaMek Java mass and round-trips %s through loader, store, live weight, duplicate, draft, custom save, and BLK export',
    async (blkSuffix, canonicalFile, fixedFireCon, fallbackFireCon) => {
      const pinned = findPinnedSmallSupport(blkSuffix);
      const blkDef = await importBlkSuccess(pinned.content);
      expect(blkDef.baseChassisFireConWeight).toBe(fixedFireCon);

      const normalized = normalizeVehicleConfiguration(blkDef);
      expect(normalized.baseChassisFireConWeight).toBe(fixedFireCon);
      const session = createVehicleSession(normalized, {
        id: 'session-firecon',
        createdAt: 100,
      });
      expect(session.baseChassisFireConWeight).toBe(fixedFireCon);

      const blkState = mapToVehicleState(blkDef);
      const canonicalState = mapToVehicleState(
        readCanonicalVehicle(canonicalFile),
      );
      expect(blkState.baseChassisFireConWeight).toBe(fixedFireCon);
      expect(canonicalState.baseChassisFireConWeight).toBe(fixedFireCon);

      // Live mounted weight honors fixed baseChassisFireConWeight (MiscType.java:707-711).
      const blkMounted = computeVehicleMountedWeightFigures(
        blkState,
        resolveCatalog,
      );
      const fireConMount = blkMounted.mounts.find(
        (m) => m.id === 'advanced-fire-control',
      );
      expect(fireConMount?.weight).toBe(fixedFireCon);

      const blkWeight = computeVehicleWeightBreakdown(blkState, resolveCatalog);
      const canonicalWeight = computeVehicleWeightBreakdown(
        canonicalState,
        resolveCatalog,
      );
      expect(blkWeight.isComplete).toBe(true);
      expect(blkWeight.issues).toEqual([]);
      expect(blkWeight.exact).toBeCloseTo(pinned.java.total, 9);
      expect(canonicalWeight.exact).toBeCloseTo(pinned.java.total, 9);

      // Independent SupportVehicleUnitHandler + computeSupportVehicleWeight reference agrees.
      const parsed = new BlkParserService().parse(pinned.content);
      if (!parsed.success) throw new Error('Failed to parse pinned Boreas BLK');
      const handled = new SupportVehicleUnitHandler().parse(
        parsed.data.document,
      );
      if (!handled.success) throw new Error('Failed to handle pinned Boreas');
      const refWeight = computeSupportVehicleWeight(
        handled.data.unit,
        createSupportRegistryMass(handled.data.unit.techBase),
      );
      expect(blkWeight.exact).toBeCloseTo(refWeight.exact, 9);
      expect(refWeight.total).toBeCloseTo(pinned.java.total, 9);

      // Live edit of baseChassisFireConWeight (+0.04 t) updates mounted mass & survives all seams.
      const store = createVehicleFromFullState(blkState);
      store.setState({ baseChassisFireConWeight: 0.05 });
      const editedState = store.getState();
      const editedWeight = computeVehicleWeightBreakdown(
        editedState,
        resolveCatalog,
      );
      expect(editedWeight.isComplete).toBe(true);
      expect(editedWeight.exact! - blkWeight.exact!).toBeCloseTo(0.04, 9);

      // Duplicate preserves baseChassisFireConWeight.
      const dup = duplicateVehicle(editedState.id)!.getState();
      expect(dup.baseChassisFireConWeight).toBe(0.05);
      expect(
        computeVehicleWeightBreakdown(dup, resolveCatalog).exact,
      ).toBeCloseTo(editedWeight.exact!, 9);

      // Draft persistence + hydrate restores baseChassisFireConWeight.
      store.getState().markModified();
      const rawDraft = localStorage.getItem(
        `megamek-vehicle-${editedState.id}`,
      );
      expect(rawDraft).not.toBeNull();
      const draft = JSON.parse(rawDraft!) as { state: Record<string, unknown> };
      expect(draft.state.baseChassisFireConWeight).toBe(0.05);
      clearAllVehicleStores(false);
      const hydrated = hydrateOrCreateVehicle(editedState.id, {
        name: 'Fallback',
        tonnage: 0.75,
        techBase: TechBase.CLAN,
        motionType: GroundMotionType.HOVER,
        unitType: UnitType.SUPPORT_VEHICLE,
      }).getState();
      expect(hydrated.baseChassisFireConWeight).toBe(0.05);
      expect(
        computeVehicleWeightBreakdown(hydrated, resolveCatalog).exact,
      ).toBeCloseTo(editedWeight.exact!, 9);

      // Custom library serializer -> reopen -> second save preserves baseChassisFireConWeight.
      const savedOnce = saveAsJson(editedState, 'boreas-firecon-1');
      expect(savedOnce.baseChassisFireConWeight).toBe(0.05);
      const reopenedSaved = mapToVehicleState(savedOnce);
      expect(reopenedSaved.baseChassisFireConWeight).toBe(0.05);
      expect(
        computeVehicleWeightBreakdown(reopenedSaved, resolveCatalog).exact,
      ).toBeCloseTo(editedWeight.exact!, 9);
      const savedTwice = saveAsJson(reopenedSaved, 'boreas-firecon-2');
      expect(savedTwice.baseChassisFireConWeight).toBe(0.05);

      // BLK export -> BLK reopen preserves baseChassisFireConWeight and mass.
      const exported = exportVehicleUnit(editedState);
      expect(exported.success).toBe(true);
      expect(exported.content).toContain(
        '<baseChassisFireConWeight>\n0.05\n</baseChassisFireConWeight>',
      );
      const reopenedBlk = mapToVehicleState(
        await importBlkSuccess(exported.content!),
      );
      expect(reopenedBlk.baseChassisFireConWeight).toBe(0.05);
      expect(
        computeVehicleWeightBreakdown(reopenedBlk, resolveCatalog).exact,
      ).toBeCloseTo(editedWeight.exact!, 9);

      // Explicit zero falls back to weapon-based fire control mass (MiscType.java:709-723).
      const zeroFireConState: VehicleState = {
        ...blkState,
        baseChassisFireConWeight: 0,
      };
      const zeroMounted = computeVehicleMountedWeightFigures(
        zeroFireConState,
        resolveCatalog,
      );
      expect(
        zeroMounted.mounts.find((m) => m.id === 'advanced-fire-control')
          ?.weight,
      ).toBe(fallbackFireCon);
    },
  );

  it('distinguishes explicit zero from optional omission across loader, store, duplicate, draft, serializer, and BLK export', async () => {
    // Explicit zero: pinned Hesiod Utility Vehicle Prime (Cargo).json has baseChassisFireConWeight: 0.0.
    const hesiodState = mapToVehicleState(
      readCanonicalVehicle('Hesiod Utility Vehicle Prime (Cargo).json'),
    );
    expect(Object.hasOwn(hesiodState, 'baseChassisFireConWeight')).toBe(true);
    expect(hesiodState.baseChassisFireConWeight).toBe(0);

    const hesiodStore = createVehicleFromFullState(hesiodState);
    const hesiodDup = duplicateVehicle(hesiodState.id)!.getState();
    expect(hesiodDup.baseChassisFireConWeight).toBe(0);

    hesiodStore.getState().markModified();
    const hesiodDraft = JSON.parse(
      localStorage.getItem(`megamek-vehicle-${hesiodState.id}`)!,
    ) as { state: Record<string, unknown> };
    expect(Object.hasOwn(hesiodDraft.state, 'baseChassisFireConWeight')).toBe(
      true,
    );
    expect(hesiodDraft.state.baseChassisFireConWeight).toBe(0);

    clearAllVehicleStores(false);
    const hesiodHydrated = hydrateOrCreateVehicle(hesiodState.id, {
      name: 'Fallback',
      tonnage: 7,
      techBase: TechBase.INNER_SPHERE,
      motionType: GroundMotionType.WHEELED,
      unitType: UnitType.SUPPORT_VEHICLE,
    }).getState();
    expect(hesiodHydrated.baseChassisFireConWeight).toBe(0);

    const hesiodSaved = saveAsJson(hesiodState, 'hesiod-zero-firecon');
    expect(Object.hasOwn(hesiodSaved, 'baseChassisFireConWeight')).toBe(true);
    expect(hesiodSaved.baseChassisFireConWeight).toBe(0);
    expect(mapToVehicleState(hesiodSaved).baseChassisFireConWeight).toBe(0);

    const hesiodExport = exportVehicleUnit(hesiodState);
    expect(hesiodExport.success).toBe(true);
    expect(hesiodExport.content).toContain(
      '<baseChassisFireConWeight>\n0\n</baseChassisFireConWeight>',
    );
    const hesiodReopenedBlk = mapToVehicleState(
      await importBlkSuccess(hesiodExport.content!),
    );
    expect(hesiodReopenedBlk.baseChassisFireConWeight).toBe(0);

    // Optional omission: Boreas A with <baseChassisFireConWeight> removed stays omitted everywhere.
    const boreasNoTagBlk = findPinnedSmallSupport(
      'Boreas Cavalry Hovercraft A.blk',
    ).content.replace(
      /<baseChassisFireConWeight>[\s\S]*?<\/baseChassisFireConWeight>\s*/i,
      '',
    );
    const omittedDef = await importBlkSuccess(boreasNoTagBlk);
    expect(Object.hasOwn(omittedDef, 'baseChassisFireConWeight')).toBe(false);
    const omittedState = mapToVehicleState(omittedDef);
    expect(omittedState.baseChassisFireConWeight).toBeUndefined();
    expect(Object.hasOwn(omittedState, 'baseChassisFireConWeight')).toBe(false);

    // Omitted falls back to 10% of 0.04 t Support Laser = 0.004 t.
    expect(
      computeVehicleMountedWeightFigures(
        omittedState,
        resolveCatalog,
      ).mounts.find((m) => m.id === 'advanced-fire-control')?.weight,
    ).toBe(0.004);

    const omittedStore = createVehicleFromFullState(omittedState);
    expect(
      duplicateVehicle(omittedState.id)!.getState().baseChassisFireConWeight,
    ).toBeUndefined();
    omittedStore.getState().markModified();
    const omittedDraft = JSON.parse(
      localStorage.getItem(`megamek-vehicle-${omittedState.id}`)!,
    ) as { state: Record<string, unknown> };
    expect(Object.hasOwn(omittedDraft.state, 'baseChassisFireConWeight')).toBe(
      false,
    );
    const omittedSaved = saveAsJson(omittedState, 'boreas-omitted-firecon');
    expect(Object.hasOwn(omittedSaved, 'baseChassisFireConWeight')).toBe(false);
    const omittedExport = exportVehicleUnit(omittedState);
    expect(omittedExport.success).toBe(true);
    expect(omittedExport.content).not.toContain('<baseChassisFireConWeight>');
  });
});
