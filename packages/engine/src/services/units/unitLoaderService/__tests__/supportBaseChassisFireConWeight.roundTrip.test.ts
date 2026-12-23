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
import {
  mapVehicleTurretContext,
  serializeVehicleTurretContext,
} from '@/services/conversion/vehicleTurretContext';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { createSupportRegistryMass } from '@/services/units/handlers/supportRegistryMass';
import { SupportVehicleUnitHandler } from '@/services/units/handlers/SupportVehicleUnitHandler';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import {
  clearAllVehicleStores,
  createVehicleFromFullState,
  duplicateVehicle,
  hydrateOrCreateVehicle,
} from '@/stores/vehicleStoreRegistry';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { pickPersistedVehicleState } from '@/unit-editor/unitDraftPersistence';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';
import smallSupportSources from '@/utils/construction/vehicle/__tests__/supportSmallVehicle.pinned.json';
import { computeVehicleMountedWeightFigures } from '@/utils/construction/vehicle/mountedWeight';
import { computeSupportVehicleWeight } from '@/utils/construction/vehicle/supportWeight';
import { computeVehicleWeightBreakdown } from '@/utils/construction/vehicle/weightComposition';
import { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

import { createVehicleSession } from '../createVehicleSession';
import {
  mapToVehicleState,
  normalizeVehicleConfiguration,
} from '../vehicleMapping';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

function findPinnedSmallSupport(suffix: string) {
  const row = smallSupportSources.find((entry) => entry.path.endsWith(suffix));
  if (!row) throw new Error(`Missing pinned small support fixture: ${suffix}`);
  return row;
}

function readCanonicalVehicle(fileName: string): Record<string, unknown> {
  return JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/vehicles', fileName),
      'utf8',
    ),
  ) as Record<string, unknown>;
}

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
        era: Era.LATE_SUCCESSION_WARS,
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

  it('enforces native applicability across SupportVTOL, LargeSupportTank, Combat Tank/VTOL, and non-Omni support export', async () => {
    // SupportVTOL supports baseChassisFireConWeight (BLKSupportVTOLFile.java:193-195)
    // while never materializing baseChassisSecondaryTurretWeight (:125).
    const supportVtolDef = readCanonicalVehicle(
      'Apple-Churchill Surveillance VTOL.json',
    );
    const supportVtolState = mapToVehicleState({
      ...supportVtolDef,
      isOmni: true,
      baseChassisTurretWeight: 0,
      baseChassisTurret2Weight: 1.5,
      baseChassisFireConWeight: 0.5,
    });
    expect(supportVtolState.baseChassisFireConWeight).toBe(0.5);
    expect(supportVtolState.baseChassisSecondaryTurretWeight).toBeUndefined();
    expect(
      saveAsJson(supportVtolState, 'sv-vtol-firecon').baseChassisFireConWeight,
    ).toBe(0.5);
    const svVtolExport = exportVehicleUnit(supportVtolState);
    expect(svVtolExport.success).toBe(true);
    expect(svVtolExport.content).toContain(
      '<baseChassisFireConWeight>\n0.5\n</baseChassisFireConWeight>',
    );

    // LargeSupportTank supports baseChassisFireConWeight including basic-fire-control
    // override and explicit 0 fallback (BLKLargeSupportTankFile.java:192-194, MiscType.java:706-724).
    const largeSupportBlk = [
      '<BlockVersion>\n1\n</BlockVersion>',
      '<Version>\nMAM0\n</Version>',
      '<UnitType>\nLargeSupportTank\n</UnitType>',
      '<Name>\nOmni Large Support\n</Name>',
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
      '<structural_tech_rating>\n3\n</structural_tech_rating>',
      '<engine_tech_rating>\n3\n</engine_tech_rating>',
      '<armor_tech_rating>\n3\n</armor_tech_rating>',
      '<armor>\n10\n8\n8\n8\n8\n6\n</armor>',
      '<Front Equipment>\nISLargeLaser\n</Front Equipment>',
      '<Body Equipment>\nOmniChassisMod\nBasic Fire Control\n</Body Equipment>',
      '<omni>\n1\n</omni>',
      '<baseChassisFireConWeight>\n1.5\n</baseChassisFireConWeight>',
    ].join('\n');
    const largeState = mapToVehicleState(
      await importBlkSuccess(largeSupportBlk),
    );
    expect(largeState.baseChassisFireConWeight).toBe(1.5);
    expect(
      computeVehicleMountedWeightFigures(
        largeState,
        resolveCatalog,
      ).mounts.find((m) => m.id === 'basic-fire-control')?.weight,
    ).toBe(1.5);
    // Explicit 0 falls back to 5% of 5 t Large Laser = 0.25 -> ceil half-ton = 0.5 t.
    expect(
      computeVehicleMountedWeightFigures(
        { ...largeState, baseChassisFireConWeight: 0 },
        resolveCatalog,
      ).mounts.find((m) => m.id === 'basic-fire-control')?.weight,
    ).toBe(0.5);
    const largeExport = exportVehicleUnit(largeState);
    expect(largeExport.success).toBe(true);
    expect(largeExport.content).toContain(
      '<UnitType>\nLargeSupportTank\n</UnitType>',
    );
    expect(largeExport.content).toContain(
      '<baseChassisFireConWeight>\n1.5\n</baseChassisFireConWeight>',
    );
    expect(
      mapToVehicleState(await importBlkSuccess(largeExport.content!))
        .baseChassisFireConWeight,
    ).toBe(1.5);

    // Combat Tank & Combat VTOL never load, persist, serialize, weigh, or export
    // baseChassisFireConWeight (BLKTankFile.java:240-255, BLKVTOLFile.java:175-196, BLKFile.java:1285).
    for (const file of [
      'Manticore Heavy Tank.json',
      'Donar Assault Helicopter (Close Support).json',
    ]) {
      const combatDef = readCanonicalVehicle(file);
      const combatState = mapToVehicleState({
        ...combatDef,
        isOmni: true,
        baseChassisFireConWeight: 2.5,
      });
      expect(combatState.baseChassisFireConWeight).toBeUndefined();
      expect(Object.hasOwn(combatState, 'baseChassisFireConWeight')).toBe(
        false,
      );

      const defaultCombat = createDefaultVehicleState({
        name: 'Combat Default',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        unitType: combatState.unitType,
        motionType: combatState.motionType,
        isOmni: true,
        baseChassisFireConWeight: 2.5,
      });
      expect(defaultCombat.baseChassisFireConWeight).toBeUndefined();

      const contaminated: VehicleState = {
        ...combatState,
        baseChassisFireConWeight: 2.5,
      };
      expect(
        Object.hasOwn(
          pickPersistedVehicleState(contaminated),
          'baseChassisFireConWeight',
        ),
      ).toBe(false);
      expect(
        Object.hasOwn(
          saveAsJson(contaminated, 'combat-no-firecon'),
          'baseChassisFireConWeight',
        ),
      ).toBe(false);
      const combatExport = exportVehicleUnit(contaminated);
      expect(combatExport.success).toBe(true);
      expect(combatExport.content).not.toContain('<baseChassisFireConWeight>');

      // Even with a fire-control mount on a combat vehicle, stray baseChassisFireConWeight is ignored.
      const combatWithFireCon = computeVehicleMountedWeightFigures(
        {
          ...contaminated,
          equipment: [
            ...contaminated.equipment,
            {
              id: 'fc-1',
              equipmentId: 'advanced-fire-control',
              name: 'Advanced Fire Control',
              location: VehicleLocation.BODY,
              isRearMounted: false,
              isTurretMounted: false,
              isSponsonMounted: false,
            },
          ],
        },
        resolveCatalog,
      );
      expect(
        combatWithFireCon.mounts.find((m) => m.instanceId === 'fc-1')?.weight,
      ).not.toBe(2.5);
    }

    // Shared context owner defaults to non-support applicability.
    const combatCtx = mapVehicleTurretContext(true, false, (tag) =>
      tag === 'baseChassisFireConWeight' ? 1.5 : undefined,
    );
    expect(combatCtx.baseChassisFireConWeight).toBeUndefined();
    expect(
      serializeVehicleTurretContext({
        ...combatCtx,
        baseChassisFireConWeight: 1.5,
      }),
    ).not.toHaveProperty('baseChassisFireConWeight');

    // Non-Omni support VehicleState does not emit <baseChassisFireConWeight> in BLK (BLKFile.java:1285).
    const nonOmniSv = mapToVehicleState(readCanonicalVehicle('HoverPod.json'));
    expect(nonOmniSv.baseChassisFireConWeight).toBeUndefined();
    const nonOmniExport = exportVehicleUnit({
      ...nonOmniSv,
      isOmni: false,
      baseChassisFireConWeight: 0.5,
    });
    expect(nonOmniExport.success).toBe(true);
    expect(nonOmniExport.content).not.toContain('<baseChassisFireConWeight>');
  });

  it('fails closed on invalid baseChassisFireConWeight and missing fire-control mass facts', async () => {
    const boreasBlk = findPinnedSmallSupport(
      'Boreas Cavalry Hovercraft A.blk',
    ).content;

    // 1. Malformed / negative BLK tag fails closed on import.
    for (const bad of ['-0.01', 'not-a-number']) {
      const badBlk = boreasBlk.replace(
        /<baseChassisFireConWeight>[\s\S]*?<\/baseChassisFireConWeight>/i,
        `<baseChassisFireConWeight>\n${bad}\n</baseChassisFireConWeight>`,
      );
      expect((await importBLKDefinition(badBlk)).success).toBe(false);
    }

    // 2. Invalid store values fail closed in mounted weight, weight composition, serializer, and BLK export.
    const boreasState = mapToVehicleState(
      readCanonicalVehicle('Boreas Cavalry Hovercraft A.json'),
    );
    const hesiodState = mapToVehicleState(
      readCanonicalVehicle('Hesiod Utility Vehicle Prime (Cargo).json'),
    );
    for (const bad of [-0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        mapToVehicleState({
          ...readCanonicalVehicle('Boreas Cavalry Hovercraft A.json'),
          baseChassisFireConWeight: bad,
        }),
      ).toThrow();

      const badWithFc: VehicleState = {
        ...boreasState,
        baseChassisFireConWeight: bad,
      };
      const badMounted = computeVehicleMountedWeightFigures(
        badWithFc,
        resolveCatalog,
      );
      expect(
        badMounted.mounts.find((m) => m.id === 'advanced-fire-control')?.weight,
      ).toBeNull();
      expect(badMounted.equipment).toBeNull();
      expect(badMounted.issues.join('; ')).toMatch(/fire control/i);

      const badBreakdown = computeVehicleWeightBreakdown(
        badWithFc,
        resolveCatalog,
      );
      expect(badBreakdown.isComplete).toBe(false);
      expect(badBreakdown.exact).toBeNull();
      expect(badBreakdown.remaining).toBeNull();

      // Even without a fire-control mount (Hesiod), invalid baseChassisFireConWeight fails closed.
      const badNoFc = computeVehicleWeightBreakdown(
        { ...hesiodState, baseChassisFireConWeight: bad },
        resolveCatalog,
      );
      expect(badNoFc.isComplete).toBe(false);
      expect(badNoFc.exact).toBeNull();
      expect(badNoFc.remaining).toBeNull();
      expect(badNoFc.issues.join('; ')).toMatch(/fire control/i);

      expect(() =>
        serializeCustomVehicleState(badWithFc, {
          id: 'bad-firecon-save',
          chassis: badWithFc.chassis,
          variant: badWithFc.model,
          era: Era.LATE_SUCCESSION_WARS,
        }),
      ).toThrow();

      expect(exportVehicleUnit(badWithFc).success).toBe(false);
    }

    // 3. Missing tonnage for weapon-derived fire control fails closed instead of charging catalog 0.
    const noTonnage = computeVehicleMountedWeightFigures(
      {
        unitType: UnitType.SUPPORT_VEHICLE,
        turret: null,
        secondaryTurret: null,
        baseChassisFireConWeight: 0,
        equipment: [
          {
            id: 'fc-missing-tonnage',
            equipmentId: 'basic-fire-control',
            name: 'Basic Fire Control',
            location: VehicleLocation.BODY,
            isRearMounted: false,
            isTurretMounted: false,
            isSponsonMounted: false,
          },
        ],
      },
      resolveCatalog,
    );
    expect(noTonnage.mounts[0].weight).toBeNull();
    expect(noTonnage.equipment).toBeNull();
    expect(noTonnage.unresolvedMountIds).toContain('fc-missing-tonnage');

    // 4. Unresolved non-ammo mount makes weapon-derived fire control unresolved (never silent 0).
    const unresolvedBasis = computeVehicleMountedWeightFigures(
      {
        ...boreasState,
        baseChassisFireConWeight: 0,
        equipment: [
          ...boreasState.equipment,
          {
            id: 'unknown-weapon-mount',
            equipmentId: 'missing-custom-weapon',
            name: 'Missing Custom Weapon',
            location: VehicleLocation.FRONT,
            isRearMounted: false,
            isTurretMounted: false,
            isSponsonMounted: false,
          },
        ],
      },
      resolveCatalog,
    );
    expect(
      unresolvedBasis.mounts.find((m) => m.id === 'advanced-fire-control')
        ?.weight,
    ).toBeNull();
    expect(unresolvedBasis.equipment).toBeNull();
  });
});
