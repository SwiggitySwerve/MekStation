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
import {
  mapVehicleTurretContext,
  serializeVehicleTurretContext,
} from '@/services/conversion/vehicleTurretContext';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { pickPersistedVehicleState } from '@/unit-editor/unitDraftPersistence';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';
import { computeVehicleMountedWeightFigures } from '@/utils/construction/vehicle/mountedWeight';
import { computeVehicleWeightBreakdown } from '@/utils/construction/vehicle/weightComposition';
import { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

import { mapToVehicleState } from '../vehicleMapping';
import {
  findPinnedSmallSupport,
  readCanonicalVehicle,
  importBlkSuccess,
  saveAsJson,
  resolveCatalog,
} from './supportBaseChassisFireConWeight.roundTrip.test-helpers';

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

describe('support vehicle baseChassisFireConWeight end-to-end fidelity', () => {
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
