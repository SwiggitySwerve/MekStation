import { defaultCatalogAmmoLookup } from '@/simulation/runner/UnitHydrationAmmo';
import {
  getEquipmentEntry,
  normalizeEquipmentId,
  resolveAmmoBV,
  resolveEquipmentBV,
} from '@/utils/construction/equipmentBV';

describe('converted vehicle and aerospace equipment identities', () => {
  // MegaMek 48fcb2f64, ISSRM4OS.java:75, LongTomCannon.java:60-73,
  // PrototypeRL20.java:55-67, CLChemicalLaserMedium.java:56-74,
  // ISRISCHyperLaser.java:70-83, InfantrySupportWireGuidedMissileWeapon.java:57-64.
  // Mech weaponInputs applies the single-use BV reduction to the base SRM.
  it.each([
    ['long-tom-cannon', 'long-tom', 329, 20],
    [
      'prototype-rocket-launcher-20',
      'rocketlauncher20prototype-registry',
      19,
      1.25,
    ],
    ['medium-chemical-laser', 'clan-medium-chemical-laser', 37, 2],
    ['risc-hyper-laser', 'isrischyperlaser-registry', 596, 24],
    [
      'wire-guided-missile-launcher:size:1.0',
      'wire-guided-missile-launcher-registry',
      0,
      0,
    ],
  ] as const)(
    'recognizes the exact catalog identity for %s',
    (input, id, battleValue, heat) => {
      expect(getEquipmentEntry(input)?.id).toBe(id);
      expect(resolveEquipmentBV(input)).toEqual({
        battleValue,
        heat,
        resolved: true,
      });
    },
  );
  it('uses the base SRM only for BV pricing, without identifying a one-shot as a standard mount', () => {
    expect(resolveEquipmentBV('issrm4-os')).toEqual({
      battleValue: 39,
      heat: 0.75,
      resolved: true,
    });
    expect(getEquipmentEntry('issrm4-os')?.id).not.toBe('srm-4');
  });

  // AmmoType.createISMGAmmo / createCLMGAmmo and their Half factories.
  it.each([
    ['IS Ammo MG - Full', 'ammo-mg-full', 200],
    ['ISAmmoMG - Full', 'ammo-mg-full', 200],
    ['IS Machine Gun Ammo - Full', 'ammo-mg-full', 200],
    ['Clan Ammo MG - Full', 'ammo-mg-full', 200],
    ['Clan Machine Gun Ammo - Full', 'ammo-mg-full', 200],
    ['IS Ammo MG - Half', 'machine-gun-ammo-half', 100],
    ['IS Machine Gun Ammo - Half', 'machine-gun-ammo-half', 100],
    ['Clan Ammo MG - Half', 'machine-gun-ammo-half', 100],
    ['Clan Machine Gun Ammo - Half', 'machine-gun-ammo-half', 100],
  ] as const)('preserves the native MG bin %s', (input, id, shotsPerTon) => {
    for (const token of [input, input.toLowerCase(), input.toUpperCase()]) {
      expect(normalizeEquipmentId(token)).toBe(id);
      expect(defaultCatalogAmmoLookup()(token)).toMatchObject({
        id,
        shotsPerTon,
      });
    }
  });

  it.each([
    ['is-ammo-srm-6', 'ammo-srm-6', 7],
    ['is-ammo-lrm-15', 'ammo-lrm-15', 17],
    ['is-ammo-ac-20', 'ac-20-ammo', 22],
    ['IS Ammo AC/20', 'ac-20-ammo', 22],
    ['ISLRM15 Ammo', 'ammo-lrm-15', 17],
    ['is-ultra-ac-20-ammo', 'uac-20-ammo', 35],
    ['isrotaryac5-ammo', 'rotaryac5', 31],
    ['is-gauss-ammo', 'gauss-ammo', 40],
    ['clan-gauss-ammo', 'gauss-ammo', 40],
    ['clplasmacannonammo', 'clan-plasma-cannon-ammo', 21],
    ['is-ammo-lrtorpedo-20', 'ammo-lrtorpedo-20', 23],
    // Half-ton MG bins are BV 0.5 in pinned Java (AmmoType.java:6665 IS, :6701 Clan MG,
    // :6898 IS heavy); the catalog carried 0 until owner ruling 2026-11-02 question 1.
    ['clan-machine-gun-ammo-half', 'machine-gun-ammo-half', 0.5],
    ['ammo-mg-full-1', 'ammo-mg-full', 1],
    ['is-ammo-lrm-15-1', 'ammo-lrm-15', 17],
    ['is-ammo-mg-full', 'ammo-mg-full', 1],
    ['is-machine-gun-ammo-half', 'machine-gun-ammo-half', 0.5],
    ['is-light-machine-gun-ammo-full', 'light-machine-gun-ammo-full', 1],
    ['is-heavy-machine-gun-ammo-half', 'heavy-machine-gun-ammo-half', 0.5],
    ['is-ammo-ac-10-primitive', 'ammo-ac-10-primitive', 12],
    ['clarrowivammo', 'arrowivammo', 30],
    ['climpammosrm6', 'impammosrm6', 10],
  ])(
    'resolves ammunition %s without changing its variant',
    (id, canonical, bv) => {
      expect(normalizeEquipmentId(String(id))).toBe(canonical);
      expect(resolveAmmoBV(String(id))).toMatchObject({
        resolved: true,
        battleValue: bv,
      });
      expect(resolveEquipmentBV(String(id))).toMatchObject({
        resolved: true,
        battleValue: bv,
      });
    },
  );

  it.each([
    ['clermediumlaser:omni', 'clan-er-medium-laser'],
    ['ISERMediumLaser:OMNI', 'er-medium-laser'],
    ['is-ultra-ac-20-ammo:omni', 'uac-20-ammo'],
    ['clan-ammo-atm-12:omni', 'clan-ammo-atm-12'],
    ['clermediumpulselaser', 'clan-er-medium-pulse-laser'],
    ['machine-gunst', 'machine-gun'],
    ['r-isermediumlaser', 'er-medium-laser'],
    ['isarrowiv', 'arrow-iv-launcher'],
    ['clarrowiv', 'clan-arrow-iv-launcher'],
    ['is-mech-mortar-2', 'mech-mortar-2'],
    ['islongtomcannon', 'long-tom'],
    ['sv-chassis-mod-[tractor]', 'sv-chassis-mod-tractor'],
    ['rifle-cannon,-medium', 'rifle-cannon-medium'],
  ])('resolves internal name / mount spelling %s', (id, canonical) => {
    expect(normalizeEquipmentId(id)).toBe(canonical);
    expect(getEquipmentEntry(id)?.id).toBe(canonical);
  });

  it.each([
    ['is-mrm-20-ammo', 'mrm-20', 14],
    ['clan-streak-srm-6-ammo', 'clan-streak-srm-6', 15],
    ['clan-lb-10-x-ac-ammo', 'clan-lb-10-x-ac', 19],
  ])(
    'keeps ammo %s separate from the weapon sharing its catalog id',
    (id, canonical, bv) => {
      expect(getEquipmentEntry(String(id))).toMatchObject({
        id: canonical,
        battleValue: bv,
      });
      expect(resolveEquipmentBV(String(id)).battleValue).toBe(bv);
      expect(resolveAmmoBV(String(id))).toMatchObject({
        resolved: true,
        battleValue: bv,
      });
      expect(resolveEquipmentBV(String(canonical)).battleValue).toBeGreaterThan(
        Number(bv),
      );
    },
  );

  // L-EQ3/java-registry.json at MegaMek 48fcb2f6, keyed by these native identities.
  it.each([
    [
      'clermediumlaserprototype',
      'CLERMediumLaserPrototype',
      'clermediumlaserprototype-registry',
      62,
      1.5,
      1,
      undefined,
    ],
    [
      'clrocketlauncher15prototype',
      'CLRocketLauncher15Prototype',
      'clrocketlauncher15prototype-registry',
      18,
      1,
      2,
      undefined,
    ],
    [
      'is-ammo-lrm-15-artemis-capable',
      'IS Ammo LRM-15 Artemis-capable',
      'is-ammo-lrm-15-artemis-capable-registry',
      17,
      1,
      1,
      8,
    ],
    [
      'is-ammo-srm-4-narc-capable',
      'IS Ammo SRM-4 Narc-capable',
      'is-ammo-srm-4-narc-capable-registry',
      5,
      1,
      1,
      25,
    ],
    [
      'clan-ammo-lrm-15',
      'Clan Ammo LRM-15',
      'clan-ammo-lrm-15-registry',
      21,
      1,
      1,
      8,
    ],
    [
      'is-streak-srm-6-ammo',
      'IS Streak SRM 6 Ammo',
      'is-streak-srm-6-ammo-registry',
      11,
      1,
      1,
      15,
    ],
    [
      'clan-ultra-ac-20-ammo:omni',
      'Clan Ultra AC/20 Ammo',
      'clan-ultra-ac-20-ammo-registry',
      42,
      1,
      1,
      5,
    ],
  ] as const)(
    'resolves the added Java variant %s',
    (input, native, id, battleValue, weight, criticalSlots, shotsPerTon) => {
      expect(getEquipmentEntry(input)).toMatchObject({
        id,
        battleValue,
        weight,
        criticalSlots,
        shotsPerTon,
        special: expect.arrayContaining([
          expect.stringContaining(': ' + native),
        ]),
      });
      expect(resolveEquipmentBV(input)).toMatchObject({
        resolved: true,
        battleValue,
      });
    },
  );
  it('does not substitute a different item for a missing variant', () => {
    expect(getEquipmentEntry('totally-unknown-ammo:omni')).toBeUndefined();
    expect(resolveEquipmentBV('totally-unknown-ammo:omni').resolved).toBe(
      false,
    );
  });
});
