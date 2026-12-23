/**
 * TestTank disaggregated mountedEquipment terms for combat tanks and VTOLs.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `TestEntity.java:149-150`: combat `Tank` and `VTOL` dispatch to `TestTank`.
 * - `TestEntity.java:627-668`: `getWeightMiscEquip()` sums `getMisc()` excluding
 *   structure/armor/heat-sink misc flags (`TestTank` inherits `includeMiscEquip -> true`).
 * - `TestEntity.java:716-725`: `getWeightWeapon()` sums `getTotalWeaponList()` (`WeaponType`).
 * - `TestEntity.java:753-770`: `getWeightAmmo()` sums `getAmmo()` (`AmmoType`).
 * - `TestEntity.java:2065-2067`: `getArmoredComponentWeight()` returns `0` (`TestTank` does not override).
 * - `Mounted.java:272-280`, `Entity.java:5105-5134`: partition by `WeaponType`, `AmmoType`, `MiscType`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IEquipmentItem } from '@/types/equipment';
import type { IVehicleMountedEquipment } from '@/types/unit/VehicleInterfaces';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  computeNativeTankWeight,
  computeNativeVTOLWeight,
} from '@/services/units/handlers/vehicleHandlerWeight';
import { VehicleUnitHandler } from '@/services/units/handlers/VehicleUnitHandler';
import { VTOLUnitHandler } from '@/services/units/handlers/VTOLUnitHandler';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { RulesLevel, TechBase } from '@/types/enums';
import { EquipmentCategory as C } from '@/types/equipment/EquipmentCategory';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';

import { classifyTestTankMount } from '../mountedEquipmentTerms';
import {
  computeVehicleMountedWeightBreakdown,
  computeVehicleMountedWeightFigures,
  type VehicleMountedWeightState,
} from '../mountedWeight';
import {
  computeVehicleWeightBreakdown,
  computeVehicleWeightFigures,
} from '../weightComposition';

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
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

const item = (
  id: string,
  weight: number,
  category: C,
  extra?: Partial<IEquipmentItem>,
): IEquipmentItem => ({
  id,
  name: id,
  weight,
  heat: 0,
  category,
  techBase: TechBase.INNER_SPHERE,
  rulesLevel: RulesLevel.STANDARD,
  introductionYear: 3025,
  criticalSlots: 1,
  costCBills: 0,
  battleValue: 0,
  ...extra,
});

const mount = (
  id: string,
  equipmentId: string,
  location: VehicleLocation = VehicleLocation.FRONT,
  extra?: Partial<IVehicleMountedEquipment>,
): IVehicleMountedEquipment => ({
  id,
  equipmentId,
  name: equipmentId,
  location,
  isTurretMounted:
    location === VehicleLocation.TURRET ||
    location === VehicleLocation.TURRET_2,
  isRearMounted: location === VehicleLocation.REAR,
  isSponsonMounted: false,
  ...extra,
});

const baseMounted = (
  equipment: readonly IVehicleMountedEquipment[],
  extra?: Partial<VehicleMountedWeightState>,
): VehicleMountedWeightState => ({
  unitType: UnitType.VEHICLE,
  tonnage: 50,
  equipment,
  turret: null,
  secondaryTurret: null,
  ...extra,
});

describe('TestTank disaggregated mountedEquipment terms', () => {
  it('disaggregates standard weapons, ammo, miscEquipment, and armoredComponents (0)', () => {
    const catalog: Record<string, IEquipmentItem> = {
      'medium-laser': item('medium-laser', 1, C.ENERGY_WEAPON),
      'ac-5': item('ac-5', 8, C.BALLISTIC_WEAPON),
      'lrm-10': item('lrm-10', 5, C.MISSILE_WEAPON),
      thumper: item('thumper', 15, C.ARTILLERY),
      'ac-5-ammo': item('ac-5-ammo', 1, C.AMMUNITION),
      'lrm-10-ammo': item('lrm-10-ammo', 1, C.AMMUNITION),
      'guardian-ecm': item('guardian-ecm', 1.5, C.ELECTRONICS),
      'c3-slave': item('c3-slave', 1, C.ELECTRONICS),
      c3emergencymaster: item('c3emergencymaster', 2, C.ELECTRONICS),
      mace: item('mace', 3, C.PHYSICAL_WEAPON),
      case: item('case', 0.5, C.MISC_EQUIPMENT),
    };
    const equipment = [
      mount('m1', 'medium-laser'),
      mount('m2', 'ac-5'),
      mount('m3', 'lrm-10'),
      mount('m4', 'thumper'),
      mount('m5', 'ac-5-ammo', VehicleLocation.BODY, { isAmmo: true }),
      mount('m6', 'lrm-10-ammo', VehicleLocation.BODY, { isAmmo: true }),
      mount('m7', 'guardian-ecm', VehicleLocation.BODY),
      mount('m8', 'c3-slave', VehicleLocation.BODY),
      mount('m9', 'c3emergencymaster', VehicleLocation.BODY),
      mount('m10', 'mace', VehicleLocation.FRONT),
      mount('m11', 'case', VehicleLocation.BODY),
    ];

    const calls: Array<[string, boolean | undefined]> = [];
    const resolve = (id: string, isAmmo?: boolean) => {
      calls.push([id, isAmmo]);
      return catalog[id];
    };

    const result = computeVehicleMountedWeightBreakdown(
      baseMounted(equipment),
      resolve,
    );

    // Exact resolver call order and count are preserved (once per mount).
    expect(calls).toEqual(
      equipment.map((m) => [m.equipmentId, m.isAmmo === true]),
    );
    expect(result).toMatchObject({
      equipment: 39,
      weapons: 29,
      ammo: 2,
      miscEquipment: 8,
      armoredComponents: 0,
      unresolvedMountIds: [],
      issues: [],
    });
  });

  it('classifies native MegaMek WeaponType items stored outside fire-weapon categories as weapons', () => {
    const catalog: Record<string, IEquipmentItem> = {
      tag: item('tag', 1, C.ELECTRONICS),
      'clan-tag': item('clan-tag', 1, C.ELECTRONICS),
      'light-tag': item('light-tag', 0.5, C.ELECTRONICS),
      'clan-light-tag': item('clan-light-tag', 0.5, C.ELECTRONICS),
      'c3-master': item('c3-master', 5, C.ELECTRONICS),
      'c3-boosted-master': item('c3-boosted-master', 6, C.ELECTRONICS),
      'b-pod': item('b-pod', 1, C.MISC_EQUIPMENT),
      'm-pod': item('m-pod', 1, C.MISC_EQUIPMENT),
      'risc-apds': item('risc-apds', 3, C.MISC_EQUIPMENT),
      'vehicular-grenade-launcher': item(
        'vehicular-grenade-launcher',
        0.5,
        C.MISC_EQUIPMENT,
      ),
      ams: item('ams', 0.5, C.MISC_EQUIPMENT),
      // Real MiscType items that stay in miscEquipment:
      antipersonnelpod: item('antipersonnelpod', 0.5, C.MISC_EQUIPMENT),
      chaffpod: item('chaffpod', 1, C.MISC_EQUIPMENT),
      'vehicular-mine-dispenser': item(
        'vehicular-mine-dispenser',
        0.5,
        C.MISC_EQUIPMENT,
      ),
      'spot-welder': item('spot-welder', 2, C.MISC_EQUIPMENT),
    };
    const equipment = Object.keys(catalog).map((id, i) => mount(`m-${i}`, id));
    const result = computeVehicleMountedWeightBreakdown(
      baseMounted(equipment),
      (id) => catalog[id],
    );
    expect(result).toMatchObject({
      weapons: 20,
      ammo: 0,
      miscEquipment: 4,
      armoredComponents: 0,
      equipment: 24,
    });
  });

  it('classifies shared-id ams ammo and coolant-pod as ammo, never weapons or misc', () => {
    const equipment = [
      mount('m-ams-gun', 'ams', VehicleLocation.FRONT, { isAmmo: false }),
      mount('m-ams-bin', 'ams', VehicleLocation.BODY, { isAmmo: true }),
      mount('m-coolant', 'coolant-pod', VehicleLocation.BODY),
      mount('m-ecm', 'guardian-ecm', VehicleLocation.BODY),
    ];
    const result = computeVehicleMountedWeightBreakdown(
      baseMounted(equipment),
      (id, isAmmo) => {
        if (id === 'ams' && isAmmo) return item('ams', 1, C.AMMUNITION);
        if (id === 'ams') return item('ams', 0.5, C.BALLISTIC_WEAPON);
        if (id === 'coolant-pod')
          return item('coolant-pod', 1, C.MISC_EQUIPMENT);
        if (id === 'guardian-ecm')
          return item('guardian-ecm', 1.5, C.ELECTRONICS);
        return undefined;
      },
    );
    expect(result).toMatchObject({
      weapons: 0.5,
      ammo: 2,
      miscEquipment: 1.5,
      armoredComponents: 0,
      equipment: 4,
    });
  });

  it('preserves explicit ammo precedence (fail-closed unknown) when an isAmmo mount falls back to a non-ammo record', () => {
    expect(
      classifyTestTankMount(item('ams', 0.5, C.BALLISTIC_WEAPON), true),
    ).toBe('unknown');
    expect(
      classifyTestTankMount(item('medium-laser', 1, C.ENERGY_WEAPON), true),
    ).toBe('unknown');
    // Genuine ammo and Coolant Pod remain ammo even with explicit isAmmo.
    expect(classifyTestTankMount(item('ams', 1, C.AMMUNITION), true)).toBe(
      'ammo',
    );
    expect(
      classifyTestTankMount(item('coolant-pod', 1, C.MISC_EQUIPMENT), true),
    ).toBe('ammo');

    const result = computeVehicleMountedWeightBreakdown(
      baseMounted([
        mount('m-laser', 'medium-laser'),
        mount('m-fallback-ammo', 'ams', VehicleLocation.BODY, { isAmmo: true }),
      ]),
      (id) =>
        id === 'medium-laser'
          ? item('medium-laser', 1, C.ENERGY_WEAPON)
          : item('ams', 0.5, C.BALLISTIC_WEAPON),
    );
    expect(result).toMatchObject({
      weapons: null,
      ammo: null,
      miscEquipment: null,
      armoredComponents: 0,
    });
  });

  it('keeps genuine MiscType heavy-armor and non-registry negatives in miscEquipment while excluding non-registry structure/armor placeholders', () => {
    const catalog: Record<string, IEquipmentItem> = {
      'medium-laser': item('medium-laser', 1, C.ENERGY_WEAPON),
      'heavy-armor': item('heavy-armor', 0, C.MISC_EQUIPMENT),
      'is-endo-steel': item('is-endo-steel', 0, C.MISC_EQUIPMENT),
      'industrial-structure': item('industrial-structure', 0, C.MISC_EQUIPMENT),
      'internal-structure-slot-body': item(
        'internal-structure-slot-body',
        0,
        C.MISC_EQUIPMENT,
      ),
      'custom-composite-sensor': item(
        'custom-composite-sensor',
        1,
        C.MISC_EQUIPMENT,
      ),
    };
    expect(classifyTestTankMount(catalog['heavy-armor'], false)).toBe(
      'miscEquipment',
    );
    expect(classifyTestTankMount(catalog['is-endo-steel'], false)).toBe(
      'excludedMisc',
    );
    expect(classifyTestTankMount(catalog['industrial-structure'], false)).toBe(
      'excludedMisc',
    );
    expect(
      classifyTestTankMount(catalog['internal-structure-slot-body'], false),
    ).toBe('excludedMisc');
    expect(
      classifyTestTankMount(catalog['custom-composite-sensor'], false),
    ).toBe('miscEquipment');

    const result = computeVehicleMountedWeightBreakdown(
      baseMounted(Object.keys(catalog).map((id, i) => mount(`m-${i}`, id))),
      (id) => catalog[id],
    );
    expect(result).toMatchObject({
      weapons: 1,
      ammo: 0,
      miscEquipment: 1,
      armoredComponents: 0,
      equipment: 2,
    });
  });

  it('excludes TestEntity.java:636-662 structure/armor/heat-sink misc flags from miscEquipment while preserving total equipment', () => {
    const catalog: Record<string, IEquipmentItem> = {
      'medium-laser': item('medium-laser', 1, C.ENERGY_WEAPON),
      'single-heat-sink': item('single-heat-sink', 1, C.MISC_EQUIPMENT),
      'double-heat-sink-prototype': item(
        'double-heat-sink-prototype',
        1,
        C.MISC_EQUIPMENT,
      ),
      'is-vehicular-stealth-registry': item(
        'is-vehicular-stealth-registry',
        0,
        C.MISC_EQUIPMENT,
      ),
      'radical-heat-sink-system': item(
        'radical-heat-sink-system',
        4,
        C.MISC_EQUIPMENT,
      ),
      modulararmor: item('modulararmor', 1, C.MISC_EQUIPMENT),
    };
    const result = computeVehicleMountedWeightBreakdown(
      baseMounted(Object.keys(catalog).map((id, i) => mount(`m-${i}`, id))),
      (id) => catalog[id],
    );
    // Equipment total preserves existing summation (8 t); miscEquipment excludes
    // F_HEAT_SINK / F_IS_DOUBLE_HEAT_SINK_PROTOTYPE / armor misc flags (4 + 1 = 5 t).
    expect(result).toMatchObject({
      equipment: 8,
      weapons: 1,
      ammo: 0,
      miscEquipment: 5,
      armoredComponents: 0,
    });
  });

  it('distinguishes real zero from unknown across empty, zero-mass, unresolved, and invalid-mass states', () => {
    // 1. Empty equipment -> explicit zeros, not null.
    expect(
      computeVehicleMountedWeightBreakdown(baseMounted([]), () => undefined),
    ).toMatchObject({
      equipment: 0,
      weapons: 0,
      ammo: 0,
      miscEquipment: 0,
      armoredComponents: 0,
    });

    // 2. Zero-mass Clan CASE + zero-mass weapon -> explicit zeros.
    expect(
      computeVehicleMountedWeightBreakdown(
        baseMounted([
          mount('m-clcase', 'case', VehicleLocation.BODY, {
            sourceIdentity: { sourceId: 'CLCASE', resolvedId: 'case' },
          }),
        ]),
        () => item('case', 0.5, C.MISC_EQUIPMENT),
      ),
    ).toMatchObject({
      equipment: 0,
      weapons: 0,
      ammo: 0,
      miscEquipment: 0,
      armoredComponents: 0,
    });

    // 3. Unresolved non-ammo mount has unknown classification -> all three equipment buckets null.
    expect(
      computeVehicleMountedWeightBreakdown(
        baseMounted([
          mount('m-laser', 'medium-laser'),
          mount('m-unknown', 'mystery-device'),
        ]),
        (id) =>
          id === 'medium-laser'
            ? item('medium-laser', 1, C.ENERGY_WEAPON)
            : undefined,
      ),
    ).toMatchObject({
      equipment: null,
      weapons: null,
      ammo: null,
      miscEquipment: null,
      armoredComponents: 0,
      unresolvedMountIds: ['m-unknown'],
    });

    // 4. Unresolved explicit ammo mount taints only ammo; weapons & miscEquipment remain known.
    expect(
      computeVehicleMountedWeightBreakdown(
        baseMounted([
          mount('m-laser', 'medium-laser'),
          mount('m-ecm', 'guardian-ecm', VehicleLocation.BODY),
          mount('m-ammo', 'missing-ammo', VehicleLocation.BODY, {
            isAmmo: true,
          }),
        ]),
        (id) => {
          if (id === 'medium-laser') return item(id, 1, C.ENERGY_WEAPON);
          if (id === 'guardian-ecm') return item(id, 1.5, C.ELECTRONICS);
          return undefined;
        },
      ),
    ).toMatchObject({
      equipment: null,
      weapons: 1,
      ammo: null,
      miscEquipment: 1.5,
      armoredComponents: 0,
      unresolvedMountIds: ['m-ammo'],
    });

    // 5. Resolved mount with invalid mass taints only its own known bucket (no subtraction from total).
    expect(
      computeVehicleMountedWeightBreakdown(
        baseMounted([
          mount('m-laser', 'bad-laser'),
          mount('m-ammo', 'ac-5-ammo', VehicleLocation.BODY, { isAmmo: true }),
          mount('m-ecm', 'guardian-ecm', VehicleLocation.BODY),
        ]),
        (id) => {
          if (id === 'bad-laser') return item(id, Number.NaN, C.ENERGY_WEAPON);
          if (id === 'ac-5-ammo') return item(id, 1, C.AMMUNITION);
          if (id === 'guardian-ecm') return item(id, 1.5, C.ELECTRONICS);
          return undefined;
        },
      ),
    ).toMatchObject({
      equipment: null,
      weapons: null,
      ammo: 1,
      miscEquipment: 1.5,
      armoredComponents: 0,
    });

    // 6. Variable-mass misc mount whose resolved mass is null taints miscEquipment only.
    expect(
      computeVehicleMountedWeightBreakdown(
        baseMounted([
          mount('m-laser', 'medium-laser'),
          mount('m-dumper', 'dumper-front', VehicleLocation.FRONT),
          mount('m-cargo', 'cargo', VehicleLocation.FRONT, {
            sourceIdentity: { sourceId: 'Cargo:SIZE:-5', resolvedId: 'cargo' },
          }),
        ]),
        (id) => {
          if (id === 'medium-laser') return item(id, 1, C.ENERGY_WEAPON);
          if (id === 'dumper-front') return item(id, 0, C.MISC_EQUIPMENT);
          if (id === 'cargo') return item(id, 0, C.MISC_EQUIPMENT);
          return undefined;
        },
      ),
    ).toMatchObject({
      equipment: null,
      weapons: 1,
      ammo: 0,
      miscEquipment: null,
      armoredComponents: 0,
    });

    // 7. Finite weapon weights whose sum overflows taint weapons (and equipment) without affecting ammo/misc.
    const overflow = computeVehicleMountedWeightBreakdown(
      baseMounted([
        mount('m-w1', 'huge-1'),
        mount('m-w2', 'huge-2'),
        mount('m-ecm', 'guardian-ecm', VehicleLocation.BODY),
      ]),
      (id) =>
        id === 'guardian-ecm'
          ? item(id, 1.5, C.ELECTRONICS)
          : item(id, Number.MAX_VALUE, C.ENERGY_WEAPON),
    );
    expect(overflow).toMatchObject({
      equipment: null,
      weapons: null,
      ammo: 0,
      miscEquipment: 1.5,
      armoredComponents: 0,
    });
    expect(overflow.issues.join(' ')).toMatch(
      /Weapons: summed mass is nonfinite/,
    );
  });

  it('includes variable misc masses (targeting computer, sponson) in miscEquipment after pricing passes', () => {
    const catalog: Record<string, IEquipmentItem> = {
      ppc: item('ppc', 7, C.ENERGY_WEAPON),
      'targeting-computer': {
        ...item('targeting-computer', 0, C.ELECTRONICS),
        variableEquipmentId: 'targeting-computer-is',
      },
      'vehicular-sponson-turret': item(
        'vehicular-sponson-turret',
        0,
        C.MISC_EQUIPMENT,
      ),
    };
    const equipment = [
      mount('m-ppc', 'ppc', VehicleLocation.LEFT, { isSponsonMounted: true }),
      mount('m-tc', 'targeting-computer', VehicleLocation.BODY),
      mount('m-st', 'vehicular-sponson-turret', VehicleLocation.BODY),
    ];
    const figures = computeVehicleMountedWeightFigures(
      baseMounted(equipment),
      (id) => catalog[id],
    );
    // PPC 7 t -> IS TC ceil(7/4)=2 t; Sponson ceil(7*0.1, 0.5)=1 t -> miscEquipment = 3 t.
    expect(figures).toMatchObject({
      weapons: 7,
      ammo: 0,
      miscEquipment: 3,
      armoredComponents: 0,
      equipment: 10,
    });
  });

  it('propagates disaggregated terms through computeVehicleWeightBreakdown and computeVehicleWeightFigures for combat tanks and VTOLs, while omitting them for support vehicles', () => {
    const laser = item('medium-laser', 1, C.ENERGY_WEAPON);
    const ecm = item('guardian-ecm', 1.5, C.ELECTRONICS);
    const ammo = item('mg-ammo', 0.5, C.AMMUNITION);
    const catalog: Record<string, IEquipmentItem> = {
      'medium-laser': laser,
      'guardian-ecm': ecm,
      'mg-ammo': ammo,
    };
    const equipment = [
      mount('m1', 'medium-laser', VehicleLocation.TURRET),
      mount('m2', 'guardian-ecm', VehicleLocation.BODY),
      mount('m3', 'mg-ammo', VehicleLocation.BODY, { isAmmo: true }),
    ];

    for (const unitType of [UnitType.VEHICLE, UnitType.VTOL] as const) {
      const state = {
        ...createDefaultVehicleState({
          name: `Combat ${unitType}`,
          tonnage: 50,
          techBase: TechBase.INNER_SPHERE,
          motionType:
            unitType === UnitType.VTOL
              ? GroundMotionType.VTOL
              : GroundMotionType.TRACKED,
          unitType,
        }),
        turret:
          unitType === UnitType.VTOL
            ? { type: TurretType.CHIN, rotationArc: 180 }
            : { type: TurretType.SINGLE, rotationArc: 360 },
        equipment,
      };
      const expected = {
        weapons: 1,
        ammo: 0.5,
        miscEquipment: 1.5,
        armoredComponents: 0,
        equipment: 3,
      };
      expect(
        computeVehicleWeightBreakdown(state, (id) => catalog[id]),
      ).toMatchObject(expected);
      expect(
        computeVehicleWeightFigures(state, (id) => catalog[id]),
      ).toMatchObject(expected);
    }

    const supportState = {
      ...createDefaultVehicleState({
        name: 'Support preservation',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        unitType: UnitType.SUPPORT_VEHICLE,
      }),
      equipment,
    };
    const supportResult = computeVehicleWeightBreakdown(
      supportState,
      (id) => catalog[id],
    );
    expect(supportResult.equipment).toBe(3);
    expect('weapons' in supportResult).toBe(false);
    expect('ammo' in supportResult).toBe(false);
    expect('miscEquipment' in supportResult).toBe(false);
    expect('armoredComponents' in supportResult).toBe(false);
  });

  // Pinned mm-data (50f7efef0c9f775b0258f8283525ed4f906e1985) combat Tank & VTOL
  // excerpts compared against MegaMek 48fcb2f64a1b TestTank wave20 weightTerms.
  const pinnedCases = [
    {
      name: 'Puma Assault Tank PAT-007 (ISBPod + ISMGA + ISC3iUnit)',
      kind: 'tank' as const,
      blk: `<UnitType>\nTank\n</UnitType>\n<Name>\nPuma Assault Tank\n</Name>\n<Model>\nPAT-007\n</Model>\n<year>\n3069\n</year>\n<type>\nIS Level 2\n</type>\n<motion_type>\nTracked\n</motion_type>\n<cruiseMP>\n3\n</cruiseMP>\n<engine_type>\n4\n</engine_type>\n<armor_type>\n6\n</armor_type>\n<armor_tech_level>\n2\n</armor_tech_level>\n<armor>\n49\n33\n33\n24\n49\n</armor>\n<Body Equipment>\nIS Vehicle Flamer Ammo\nIS Ammo MML-7 LRM\nIS Ammo MML-7 SRM\nIS Ammo MML-7 LRM\nIS Ammo MML-7 SRM\nIS Machine Gun Ammo - Half\nIS Machine Gun Ammo - Half\nISC3iUnit\n</Body Equipment>\n<Front Equipment>\nISMML7\nISBPod\nMedium Laser\nMedium Laser\n</Front Equipment>\n<Right Equipment>\nISMML7\nMachine Gun\nMachine Gun\nISMGA\n</Right Equipment>\n<Left Equipment>\nISMML7\nMachine Gun\nMachine Gun\nISMGA\n</Left Equipment>\n<Rear Equipment>\nSmall Laser\nFlamer (Vehicle)\n</Rear Equipment>\n<Turret Equipment>\nHeavy PPC\n</Turret Equipment>\n<tonnage>\n95.0\n</tonnage>`,
      expected: {
        weapons: 30.5,
        ammo: 6,
        miscEquipment: 2.5,
        armoredComponents: 0,
        equipment: 39,
      },
    },
    {
      name: 'Galleon Light Tank GAL-300 (ISMPod + SponsonTurret)',
      kind: 'tank' as const,
      blk: `<UnitType>\nTank\n</UnitType>\n<Name>\nGalleon Light Tank\n</Name>\n<Model>\nGAL-300\n</Model>\n<year>\n3101\n</year>\n<type>\nIS Level 2\n</type>\n<motion_type>\nTracked\n</motion_type>\n<cruiseMP>\n6\n</cruiseMP>\n<engine_type>\n4\n</engine_type>\n<armor_type>\n6\n</armor_type>\n<armor_tech_level>\n1\n</armor_tech_level>\n<armor>\n25\n19\n19\n19\n27\n</armor>\n<Body Equipment>\nSponsonTurret\nIS Ammo MML-7 LRM\nIS Ammo MML-7 SRM\n</Body Equipment>\n<Front Equipment>\nISMML7\n</Front Equipment>\n<Right Equipment>\nISERSmallLaser(ST)\nISMPod\n</Right Equipment>\n<Left Equipment>\nISERSmallLaser(ST)\nISMPod\n</Left Equipment>\n<Rear Equipment>\n</Rear Equipment>\n<Turret Equipment>\nISERMediumLaser\n</Turret Equipment>\n<tonnage>\n30.0\n</tonnage>`,
      expected: {
        weapons: 8.5,
        ammo: 2,
        miscEquipment: 0.5,
        armoredComponents: 0,
        equipment: 11,
      },
    },
    {
      name: 'Padilla Anti-Missile Tank (ISAPDS + Stealth + TC + ECM)',
      kind: 'tank' as const,
      blk: `<UnitType>\nTank\n</UnitType>\n<Name>\nPadilla Anti-Missile Tank\n</Name>\n<Model>\n\n</Model>\n<year>\n3134\n</year>\n<type>\nIS Level 3\n</type>\n<motion_type>\nWheeled\n</motion_type>\n<cruiseMP>\n3\n</cruiseMP>\n<engine_type>\n4\n</engine_type>\n<armor_type>\n22\n</armor_type>\n<armor_tech_level>\n5\n</armor_tech_level>\n<armor>\n28\n25\n25\n20\n22\n</armor>\n<Body Equipment>\nIS Vehicular Stealth\nISGuardianECMSuite\nISTargeting Computer\nIS Gauss Ammo\nIS Gauss Ammo\nISAPDS Ammo\nISAPDS Ammo\n</Body Equipment>\n<Front Equipment>\n</Front Equipment>\n<Right Equipment>\n</Right Equipment>\n<Left Equipment>\n</Left Equipment>\n<Rear Equipment>\n</Rear Equipment>\n<Turret Equipment>\nISGaussRifle\nISAPDS\nISAPDS\n</Turret Equipment>\n<tonnage>\n55.0\n</tonnage>`,
      expected: {
        weapons: 21,
        ammo: 4,
        miscEquipment: 5.5,
        armoredComponents: 0,
        equipment: 30.5,
      },
    },
    {
      name: 'Fury Command Tank (Fury IIIm) (ISC3MasterBoostedSystemUnit + ISCASE)',
      kind: 'tank' as const,
      blk: `<UnitType>\nTank\n</UnitType>\n<Name>\nFury Command Tank\n</Name>\n<Model>\n(Fury IIIm)\n</Model>\n<year>\n3114\n</year>\n<type>\nMixed (IS Chassis) Advanced\n</type>\n<motion_type>\nTracked\n</motion_type>\n<cruiseMP>\n4\n</cruiseMP>\n<engine_type>\n2\n</engine_type>\n<armor_type>\n6\n</armor_type>\n<armor_tech_level>\n5\n</armor_tech_level>\n<armor>\n51\n41\n41\n33\n42\n</armor>\n<Body Equipment>\nIS Gauss Ammo\nIS Gauss Ammo\nCLRotaryAC5 Ammo\nCLRotaryAC5 Ammo\nCLRotaryAC5 Ammo\nISCASE\nISC3MasterBoostedSystemUnit\n</Body Equipment>\n<Front Equipment>\nISERMediumLaser\n</Front Equipment>\n<Right Equipment>\n</Right Equipment>\n<Left Equipment>\n</Left Equipment>\n<Rear Equipment>\n</Rear Equipment>\n<Turret Equipment>\nISGaussRifle\nCLRotaryAC5\n</Turret Equipment>\n<tonnage>\n80.0\n</tonnage>`,
      expected: {
        weapons: 32,
        ammo: 5,
        miscEquipment: 0.5,
        armoredComponents: 0,
        equipment: 37.5,
      },
    },
    {
      name: 'Nightshade ECM VTOL (VTOL weapon + misc)',
      kind: 'vtol' as const,
      blk: `<UnitType>\nVTOL\n</UnitType>\n<Name>\nNightshade ECM VTOL\n</Name>\n<Model>\n\n</Model>\n<year>\n2597\n</year>\n<type>\nIS Level 2\n</type>\n<motion_type>\nVTOL\n</motion_type>\n<transporters>\ncargobay:0.5:1:1::-1:0\n</transporters>\n<cruiseMP>\n14\n</cruiseMP>\n<engine_type>\n0\n</engine_type>\n<armor_type>\n0\n</armor_type>\n<armor_tech_level>\n5\n</armor_tech_level>\n<armor>\n10\n6\n6\n8\n2\n</armor>\n<Body Equipment>\nISGuardianECMSuite\n</Body Equipment>\n<Front Equipment>\nMedium Laser\n</Front Equipment>\n<Right Equipment>\n</Right Equipment>\n<Left Equipment>\n</Left Equipment>\n<Rear Equipment>\n</Rear Equipment>\n<Rotor Equipment>\n</Rotor Equipment>\n<tonnage>\n25.0\n</tonnage>`,
      expected: {
        weapons: 1,
        ammo: 0,
        miscEquipment: 1.5,
        armoredComponents: 0,
        equipment: 2.5,
      },
    },
    {
      name: 'Ferret Light Scout VTOL (Cargo) (VTOL zero mounted equipment)',
      kind: 'vtol' as const,
      blk: `<UnitType>\nVTOL\n</UnitType>\n<Name>\nFerret Light Scout VTOL\n</Name>\n<Model>\n(Cargo)\n</Model>\n<year>\n2972\n</year>\n<type>\nIS Level 1\n</type>\n<motion_type>\nVTOL\n</motion_type>\n<transporters>\ncargobay:2.5:1:1::-1:0\n</transporters>\n<cruiseMP>\n15\n</cruiseMP>\n<engine_type>\n0\n</engine_type>\n<armor_type>\n0\n</armor_type>\n<armor_tech_level>\n5\n</armor_tech_level>\n<armor>\n0\n0\n0\n0\n0\n</armor>\n<Body Equipment>\n</Body Equipment>\n<Front Equipment>\n</Front Equipment>\n<Right Equipment>\n</Right Equipment>\n<Left Equipment>\n</Left Equipment>\n<Rear Equipment>\n</Rear Equipment>\n<Rotor Equipment>\n</Rotor Equipment>\n<tonnage>\n5.0\n</tonnage>`,
      expected: {
        weapons: 0,
        ammo: 0,
        miscEquipment: 0,
        armoredComponents: 0,
        equipment: 0,
      },
    },
  ];

  it.each(pinnedCases)(
    'matches pinned Java TestTank terms on $name',
    ({ kind, blk, expected }) => {
      const parsed = new BlkParserService().parse(blk);
      expect(parsed.success).toBe(true);
      if (!parsed.success) throw new Error('BLK parse failed');
      const doc = parsed.data.document;
      const weights =
        kind === 'tank'
          ? (() => {
              const unit = new VehicleUnitHandler().parse(doc);
              if (!unit.success) throw new Error('Tank handler parse failed');
              return computeNativeTankWeight(doc, unit.data.unit);
            })()
          : (() => {
              const unit = new VTOLUnitHandler().parse(doc);
              if (!unit.success) throw new Error('VTOL handler parse failed');
              return computeNativeVTOLWeight(doc, unit.data.unit);
            })();
      expect(weights).toBeDefined();
      expect(weights).toMatchObject(expected);
    },
  );
});
