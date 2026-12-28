import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { CapitalArc } from '@/types/unit/CapitalShipInterfaces';
import { getLargeAerospaceAmmoBVGroup } from '@/utils/construction/battleValueAmmo';
import { calculateBattleValueForUnit } from '@/utils/construction/battleValueCalculations';
import {
  contractUnitToBVUnit,
  type IContractBVSource,
} from '@/utils/construction/contractBVUnitAdapter';

import { calculateAerospaceDefensiveBV } from '../aerospaceBVCalculator';
import { parseLargeAerospaceMount } from '../aerospaceMountFlags';
import { resolveLargeAerospaceMountBV } from '../dropShipMountBV';
import traces from './fixtures/largeAerospaceNativePools.json';

/** The shipped unit, or the stored one of the two rows whose shipped record differs. */
function unitOf(trace: (typeof traces)[number]): IContractBVSource {
  if (trace.unit) return trace.unit;
  return JSON.parse(
    readFileSync(join('public/data/units/capital', trace.catalog), 'utf8'),
  ) as IContractBVSource;
}

/** MegaMek 48fcb2f64, LargeAeroBVCalculator.java:85-142; UL-16b oracle. */
describe('large aerospace native ammo identities', () => {
  it('uses shared physical-location links for rear PPC capacitors and Apollo', () => {
    const capacitor = resolveLargeAerospaceMountBV(
      ['r-b-ppc', 'ppc-capacitor'].map((equipmentId) => ({
        equipmentId,
        location: 'LEFT_SIDE',
      })),
    );
    expect(capacitor.unresolved).toEqual([]);
    expect(
      capacitor.arcs.find((arc) => arc.arc === CapitalArc.AFT_LEFT),
    ).toMatchObject({ weaponBV: 176, arcIndependentWeaponBV: 88, heat: 15 });
    const apollo = resolveLargeAerospaceMountBV(
      ['r-b-mrm-40', 'isapollo'].map((equipmentId) => ({
        equipmentId,
        location: 'LEFT_SIDE',
      })),
    );
    expect(apollo.unresolved).toEqual([]);
    expect(
      apollo.arcs.find((arc) => arc.arc === CapitalArc.AFT_LEFT)?.weaponBV,
    ).toBeCloseTo(257.6, 8);
  });

  it('reuses MGA valuation and reports unmatched capacitor links', () => {
    const array = resolveLargeAerospaceMountBV(
      ['b-mga', ...Array<string>(4).fill('machine-gun')].map((equipmentId) => ({
        equipmentId,
        location: 'NOSE',
      })),
    );
    expect(array.unresolved).toEqual([]);
    expect(array.arcs[0].weaponBV).toBeCloseTo(33.4, 8);
    expect(
      resolveLargeAerospaceMountBV(
        ['ppc', 'ppc-capacitor', 'ppc-capacitor'].map((equipmentId) => ({
          equipmentId,
          location: 'NOSE',
        })),
      ).unresolved.map((m) => m.mountIndex),
    ).toEqual([2]);
  });

  it('preserves the native Clan PPC capacitor introduction year', () => {
    const mounts = ['clan-er-ppc', 'ppc-capacitor'].map((equipmentId) => ({
      equipmentId,
      location: 'NOSE',
    }));
    expect(
      resolveLargeAerospaceMountBV(mounts, undefined, 3100).unresolved,
    ).toHaveLength(1);
    expect(
      resolveLargeAerospaceMountBV(mounts, undefined, 3101).unresolved,
    ).toEqual([]);
  });
  it.each([
    'islookdownradar',
    'ishighresimager',
    'isinfraredimager',
    'cargo-container-10-tons',
    'caspardronecontrolsystem',
    'improvedcaspardronecontrolsystem',
    'caspariidronecontrolsystem',
    'improvedcaspariidronecontrolsystem',
    'sdsselfdestructsystem',
  ])(
    'excludes audited HULL misc %s without inventing a firing arc',
    (equipmentId) => {
      const mounts = [{ equipmentId, location: 'HULL' }];
      const result = resolveLargeAerospaceMountBV(mounts);
      expect(result.unresolved).toEqual([]);
      expect(
        result.arcs.every((arc) => arc.weaponBV === 0 && arc.heat === 0),
      ).toBe(true);
      expect(
        calculateAerospaceDefensiveBV({
          subType: UnitType.DROPSHIP,
          structuralIntegrity: 0,
          totalArmorPoints: 0,
          armorType: 'standard',
          equipment: [{ id: equipmentId, location: 'HULL' }],
        }).defensiveEquipmentBV,
      ).toBe(0);
    },
  );

  it('keeps weapons and unknown hull equipment unresolved', () => {
    expect(
      resolveLargeAerospaceMountBV(
        ['medium-laser', 'invented-controller'].map((equipmentId) => ({
          equipmentId,
          location: 'HULL',
        })),
      ).unresolved,
    ).toHaveLength(2);
  });
  it('preserves variable size separately from bin shots and mount flags', () => {
    expect(parseLargeAerospaceMount('R-B-mash-equipment:size:1.5')).toEqual({
      id: 'mash-equipment',
      size: 1.5,
    });
    expect(parseLargeAerospaceMount('r-isams-ammo:24')).toEqual({
      id: 'isams-ammo',
      quantity: '24',
    });
    for (const suffix of ['-1', 'NaN', 'Infinity', '1:24', '']) {
      expect(
        parseLargeAerospaceMount(`mash-equipment:size:${suffix}`),
      ).toBeUndefined();
    }
    expect(
      resolveLargeAerospaceMountBV([
        { equipmentId: 'medium-laser:size:1', location: 'NOSE' },
      ]).unresolved,
    ).toHaveLength(1);
  });
  it.each(traces)('completes the pinned native design $path', (trace) => {
    const { expected } = trace;
    const result = calculateBattleValueForUnit(
      contractUnitToBVUnit(unitOf(trace)),
    );
    if (result?.kind !== 'dropship' && result?.kind !== 'capital-ship')
      throw new Error('Expected large aerospace');
    expect(result.breakdown.unresolvedMounts).toEqual([]);
    expect(result.breakdown).toMatchObject({
      calculationScope: 'complete',
      final: expected.total,
    });
    expect(result.breakdown.defensive).toBeCloseTo(expected.defensive, 8);
    expect(result.breakdown.offensive).toBeCloseTo(expected.offensive, 8);
  });

  it.each([
    ['machine-gun', 'ammo-mg-full', 'MG:2'],
    ['clan-uac-20', 'clan-ultra-ac-20-ammo-registry', 'AC_ULTRA:20'],
    ['lrm-20', 'clan-ammo-lrm-20-clan-artemis-capable-registry', 'LRM:20'],
    ['atm-12', 'clan-ammo-atm-12-he', 'ATM:12'],
    ['hag40', 'hyper-assault-gauss-rifle-40-ammo-registry', 'HAG:40'],
    ['arrow-iv-launcher', 'arrowivammo', 'ARROW_IV:20'],
  ])('shares the native pool for %s and %s', (weapon, ammo, group) => {
    expect(getLargeAerospaceAmmoBVGroup(weapon)).toBe(group);
    expect(getLargeAerospaceAmmoBVGroup(ammo)).toBe(group);
  });

  it.each([
    ['b-clheavylargelaser', 244],
    ['b-clheavymediumlaser', 76],
    ['b-islongtom', 368],
    ['b-isarrowiv', 240],
  ] as const)('values the registered weapon %s once', (equipmentId, bv) => {
    const result = resolveLargeAerospaceMountBV([
      { equipmentId, location: 'NOSE' },
    ]);
    expect(result.unresolved).toEqual([]);
    expect(result.arcs[0].weaponBV).toBe(bv);
  });

  it('admits defensive quantities and screens without offensive BV', () => {
    const result = resolveLargeAerospaceMountBV(
      ['b-screen-launcher', 'ammo-screen:20', 'isams-ammo:240'].map(
        (equipmentId) => ({ equipmentId, location: 'NOSE' }),
      ),
      UnitType.WARSHIP,
    );
    expect(result.unresolved).toEqual([]);
    expect(
      result.arcs.every(
        (arc) =>
          arc.weaponBV === 0 &&
          arc.heat === 0 &&
          Object.keys(arc.ammoBVByType ?? {}).length === 0,
      ),
    ).toBe(true);
  });

  const dropShipDefense = (ids: string[]) =>
    calculateAerospaceDefensiveBV({
      subType: UnitType.DROPSHIP,
      structuralIntegrity: 0,
      totalArmorPoints: 0,
      armorType: 'standard',
      equipment: ids.map((id) => ({ id, location: 'NOSE' })),
    });

  // BVCalculator.java:549-645,936-951, pin 48fcb2f64.
  it.each([
    [0, 160],
    [1, 180],
    [20, 320],
  ])('caps %i screen shots in defense', (shots, expected) => {
    expect(
      dropShipDefense(['b-screen-launcher', `ammo-screen:${shots}`])
        .defensiveEquipmentBV,
    ).toBe(expected);
  });

  it('keeps AMS and screen ammo caps independent', () => {
    expect(
      dropShipDefense([
        'isams',
        'b-screen-launcher',
        'isams-ammo:240',
        'ammo-screen:20',
      ]).defensiveEquipmentBV,
    ).toBe(384);
    expect(
      dropShipDefense(['isams', 'ammo-screen:20']).defensiveEquipmentBV,
    ).toBe(32);
  });

  // BVCalculator.java:560-576,626-631; AmmoType.java:4053-4066, pin 48fcb2f64.
  it.each([
    [0, 96],
    [1, 107],
    [35, 118],
    [36, 129],
    [240, 192],
  ])(
    'values %i usable AMS shots with whole-ton ratios and a global cap',
    (shots, expected) => {
      const result = dropShipDefense([
        'b-isams',
        'isams',
        'r-b-isams',
        `isams-ammo:${shots}`,
      ]);
      expect(result.defensiveEquipmentBV).toBe(expected);
      expect(
        resolveLargeAerospaceMountBV(
          [{ equipmentId: 'r-b-isams', location: 'NOSE' }],
          UnitType.WARSHIP,
        ).unresolved,
      ).toEqual([]);
    },
  );
});
