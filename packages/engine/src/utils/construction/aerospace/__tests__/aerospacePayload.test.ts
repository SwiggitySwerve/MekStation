import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { computeAerospacePayload } from '../aerospacePayload';
import { resolveAerospaceAmmoMount } from '../aerospacePayloadLookup';
import { resolveAerospaceChassisFamily } from '../sourceFamily';

function makeBlk(overrides: Partial<IBlkDocument>): IBlkDocument {
  return {
    blockVersion: 1,
    version: 'MAM0',
    unitType: 'AeroSpaceFighter',
    mappedUnitType: UnitType.AEROSPACE,
    name: 'Test Craft',
    model: 'TC-1',
    year: 3067,
    type: 'IS Level 2',
    tonnage: 50,
    armor: [10, 10, 10, 10],
    equipmentByLocation: {},
    rawTags: {},
    ...overrides,
  };
}

/**
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - TestEntity.java:631-668, 716-770, 945-985
 * - TestAero.java:483-507, 1132-1140
 * - TestSmallCraft.java:153-185, 406-420
 * - TestAdvancedAerospace.java:169-206, 459-473
 * - BLKAeroSpaceFighterFile.java:241-284
 */
describe('aerospacePayload (pinned MegaMek 48fcb2f64)', () => {
  it('maps aerospace/capital BLK UnitTypes and rejects FixedWingSupport', () => {
    expect(resolveAerospaceChassisFamily('AeroSpaceFighter')).toBe(
      'aerospaceFighter',
    );
    expect(resolveAerospaceChassisFamily('ConvFighter')).toBe(
      'conventionalFighter',
    );
    expect(resolveAerospaceChassisFamily('SmallCraft')).toBe('smallCraft');
    expect(resolveAerospaceChassisFamily('Dropship')).toBe('dropShip');
    expect(resolveAerospaceChassisFamily('Jumpship')).toBe('jumpShip');
    expect(resolveAerospaceChassisFamily('Warship')).toBe('warShip');
    expect(resolveAerospaceChassisFamily('SpaceStation')).toBe('spaceStation');
    expect(resolveAerospaceChassisFamily('FixedWingSupport')).toBeUndefined();

    const fws = computeAerospacePayload(
      makeBlk({ unitType: 'FixedWingSupport' }),
    );
    expect(fws.available).toBe(false);
    if (!fws.available) {
      expect(fws.diagnostics[0]?.code).toBe('unsupported-unit-type');
    }
  });

  // TestEntity.java:763-765 skips BombType only in the inherited method.
  // TestSmallCraft.java:406-420 and TestAdvancedAerospace.java:459-473 override it.
  it.each(['TestAero', 'TestSmallCraft', 'TestAdvancedAerospace'] as const)(
    'resolves BombType by native class even without a catalog subtype for %s',
    (verifier) => {
      const fighter = verifier === 'TestAero';
      expect(
        resolveAerospaceAmmoMount('alamomissile-ammo-registry', 2, verifier),
      ).toMatchObject({
        ok: true,
        kind: fighter ? 'excluded' : 'ammo',
        weight: fighter ? 0 : 2,
        bins: fighter ? 0 : 2,
      });
    },
  );
  it('honors the native pod classes even when the catalog stores them together', () => {
    const result = computeAerospacePayload(
      makeBlk({
        equipmentByLocation: {
          Nose: [
            'ISBPod',
            'ISMPod',
            'ISAPDS',
            'Anti-Personnel Pods (A-Pods)',
            'Coolant Pod',
            '1 Compact Heat Sink',
          ],
        },
      }),
    );
    expect(result).toMatchObject({
      available: true,
      weights: { weapon: 5, miscEquip: 0.5, ammo: 1 },
    });
  });

  it('classifies TAG & C3 Master into weapon mass, excludes stealth/reflective placeholders, and computes ConvFighter stealth heat', () => {
    const doc = makeBlk({
      unitType: 'ConvFighter',
      mappedUnitType: UnitType.CONVENTIONAL_FIGHTER,
      tonnage: 30,
      engineType: 0, // Fusion
      armorType: 22, // Vehicular Stealth
      equipmentByLocation: {
        Nose: ['ISTAG', 'Medium Laser'],
        Fuselage: ['ISGuardianECMSuite', 'IS Vehicular Stealth', 'ISCASE'],
      },
    });

    const result = computeAerospacePayload(doc);
    expect(result.available).toBe(true);
    if (!result.available) return;

    expect(result.verifier).toBe('TestAero');
    // ISTAG (1 t) + Medium Laser (1 t) = 2 t
    expect(result.weights.weapon).toBe(2);
    // ISGuardianECMSuite (1.5 t) + ISCASE (0.5 t); IS Vehicular Stealth excluded (0 t)
    expect(result.weights.miscEquip).toBe(2);
    expect(result.weights.ammo).toBe(0);
    expect(result.weights.powerAmp).toBe(0);
    expect(result.weights.extraSlotFireControl).toBe(0);
    // Medium Laser heat (3) + Stealth Armor (+10) = 13
    expect(result.facts.hasStealthArmor).toBe(true);
    expect(result.facts.heatNeutralRequirement).toBe(13);
  });

  it('computes ICE ConvFighter power amplifier mass including linked PPC capacitors and excluding chemical lasers', () => {
    const doc = makeBlk({
      unitType: 'ConvFighter',
      mappedUnitType: UnitType.CONVENTIONAL_FIGHTER,
      tonnage: 50,
      engineType: 1, // ICE
      equipmentByLocation: {
        Nose: [
          'PPC',
          'PPC Capacitor',
          'CLMediumChemicalLaser',
          'CLMediumChemLaserAmmo',
        ],
      },
    });

    const result = computeAerospacePayload(doc);
    expect(result.available).toBe(true);
    if (!result.available) return;

    // PPC (7 t) + CLMediumChemicalLaser (1 t) = 8 t
    expect(result.weights.weapon).toBe(8);
    // PPC Capacitor (1 t)
    expect(result.weights.miscEquip).toBe(1);
    expect(result.weights.ammo).toBe(1);
    // Power amp basis: PPC (7 t) + linked PPC Capacitor (1 t) = 8 t -> ceil_half(0.8) = 1.0 t
    // Chemical laser excluded!
    expect(result.facts.powerAmpBasisTons).toBe(8);
    expect(result.weights.powerAmp).toBe(1);
    // Heat neutral: PPC (10) + capacitor (+5) = 15 (chemical laser excluded)
    expect(result.facts.heatNeutralRequirement).toBe(15);
  });

  it('keys CASE mass off source token (CLCASE=0, ISCASE=0.5) and deduplicates same-location ASF ISCASE', () => {
    const doc = makeBlk({
      unitType: 'AeroSpaceFighter',
      type: 'Mixed (Clan Chassis)',
      tonnage: 50,
      equipmentByLocation: {
        Nose: ['ISCASE', 'ISCASE'],
        Fuselage: ['CLCASE', 'CLCASE:OMNI'],
        'Left Wing': ['ISCASE'],
      },
    });

    const result = computeAerospacePayload(doc);
    expect(result.available).toBe(true);
    if (!result.available) return;

    // Nose deduplicates to 1 ISCASE (0.5 t), Left Wing adds 1 ISCASE (0.5 t), CLCASE = 0 t
    expect(result.weights.miscEquip).toBe(1);
  });

  it('sizes Targeting Computer from direct-fire weapons only (excluding LRMs, TAG, MGs)', () => {
    const doc = makeBlk({
      unitType: 'AeroSpaceFighter',
      type: 'Clan Level 2',
      tonnage: 60,
      equipmentByLocation: {
        Nose: [
          'CLERLargeLaser:OMNI', // 4 t direct-fire
          'CLERLargeLaser:OMNI', // 4 t direct-fire
          'CLLRM15:OMNI', // 3.5 t missile (excluded)
          'CLTAG:OMNI', // 1 t TAG (excluded from TC, counted in weapon)
        ],
        Fuselage: ['CLTargeting Computer:OMNI'],
      },
    });

    const result = computeAerospacePayload(doc);
    expect(result.available).toBe(true);
    if (!result.available) return;

    expect(result.weights.weapon).toBe(12.5);
    expect(result.facts.targetingComputerBasisTons).toBe(8);
    // Clan TC: ceil(8 / 5) = 2 t
    expect(result.weights.miscEquip).toBe(2);
  });

  it('applies exact TestSmallCraft vs per-mount ceil TestAdvancedAerospace ammo rounding', () => {
    // IS Machine Gun Ammo - Half: weight = 0.5 t, shotsPerTon = 100
    // IS Ammo LRM-5: weight = 1 t, shotsPerTon = 24
    // Let's use a 0.5 t bin with 1 slot + 1/4 t or 0.25 t? Better: pick a real ammo
    // with fractional bin weight OR verify shots rounding:
    // On SmallCraft/DropShip: 25 shots of LRM-5 (24/ton) = ceil(25/24) = 2 bins * 1 t = 2 t.
    // On SmallCraft vs WarShip with fractional bin weight (e.g. IS Ammo MG - Half: 0.5 t -> same;
    // wait: Capital / Aero ammo like Ammo NAC/10 or Half-ton bins):
    // Let's check IS Ammo AC/20 (5 shots/ton, 1 t): 6 shots -> 2 bins = 2 t.
    // And Ammo NAC/10: 50 shots/ton, 1 t -> 51 shots -> 2 bins = 2 t.
    // And Screen Launcher Ammo or Sub-Capital Ammo (e.g. 0.5 t or 0.25 t): let's also test
    // Ammo:0 -> 0 tons and un-suffixed ammo -> 1 bin.
    const dropShip = makeBlk({
      unitType: 'Dropship',
      mappedUnitType: UnitType.DROPSHIP,
      tonnage: 3000,
      motionType: 'Spheroid',
      equipmentByLocation: {
        Nose: [
          '(B) ISLRM5',
          'IS Ammo LRM-5:25', // ceil(25/24) = 2 bins * 1 t = 2 t
          'IS Ammo LRM-5:0', // 0 bins = 0 t
          'Ammo NAC/10:1', // 0.2 t unrounded on TestSmallCraft
          'Ammo NAC/10:1', // 0.2 t unrounded on TestSmallCraft
        ],
        Hull: ['ISNC3', 'ISNavalTugAdaptor'],
      },
    });

    const dsRes = computeAerospacePayload(dropShip);
    expect(dsRes.available).toBe(true);
    if (!dsRes.available) return;

    expect(dsRes.verifier).toBe('TestSmallCraft');
    expect(dsRes.weights.weapon).toBe(2);
    expect(dsRes.weights.ammo).toBeCloseTo(2.4, 9);
    // ISNC3 (3000 * 0.01 = 30) + ISNavalTugAdaptor (100 + 300 = 400) = 430
    expect(dsRes.weights.miscEquip).toBe(430);
    expect(dsRes.facts.hasNavalC3).toBe(true);

    // Same two 0.2 t NAC/10 ammo mounts on TestAdvancedAerospace ceil per mount to 0.5 t each = 1.0 t
    const capital = makeBlk({
      unitType: 'Warship',
      mappedUnitType: UnitType.WARSHIP,
      tonnage: 100_000,
      equipmentByLocation: {
        Nose: ['Ammo NAC/10:1', 'Ammo NAC/10:1'],
      },
    });
    const capRes = computeAerospacePayload(capital);
    expect(capRes.available).toBe(true);
    if (!capRes.available) return;
    expect(capRes.verifier).toBe('TestAdvancedAerospace');
    expect(capRes.weights.ammo).toBe(1);
  });

  it('partitions C3 Master as weapon vs C3 Slave as misc and distinguishes ISCASEII vs CLCASEII', () => {
    const doc = makeBlk({
      unitType: 'AeroSpaceFighter',
      type: 'Mixed (IS Chassis)',
      tonnage: 70,
      equipmentByLocation: {
        Nose: ['ISC3MasterUnit', 'ISC3SlaveUnit'],
        Fuselage: ['ISCASEII', 'CLCASEII'],
      },
    });
    const res = computeAerospacePayload(doc);
    expect(res.available).toBe(true);
    if (!res.available) return;
    expect(res.weights.weapon).toBe(5);
    // ISC3SlaveUnit (1) + ISCASEII (1) + CLCASEII (0.5) = 2.5
    expect(res.weights.miscEquip).toBe(2.5);
  });

  it('injects legacy DropShip LongTomIIICannon transporter weapon and ammo (BLKDropshipFile.java:237-245)', () => {
    const doc = makeBlk({
      unitType: 'Dropship',
      mappedUnitType: UnitType.DROPSHIP,
      tonnage: 6000,
      transporters: ['LongTomIIICannon'],
      equipmentByLocation: { Nose: [] },
    });
    const res = computeAerospacePayload(doc);
    expect(res.available).toBe(true);
    if (!res.available) return;
    // ISLongTom (30 t) + ceil(125 / 5) = 25 t ammo
    expect(res.weights.weapon).toBe(30);
    expect(res.weights.ammo).toBe(25);
  });

  it('applies ConvFighter laser insulator heat reduction via shared vehicleHeatLoad owner', () => {
    const doc = makeBlk({
      unitType: 'ConvFighter',
      mappedUnitType: UnitType.CONVENTIONAL_FIGHTER,
      tonnage: 30,
      engineType: 0,
      equipmentByLocation: {
        Nose: ['Medium Laser', 'ISLaserInsulator'],
      },
    });
    const res = computeAerospacePayload(doc);
    expect(res.available).toBe(true);
    if (!res.available) return;
    // Medium Laser (3 heat) - 1 insulator = 2
    expect(res.facts.heatNeutralRequirement).toBe(2);
    expect(res.weights.miscEquip).toBe(0.5);
  });

  it('computes TestSmallCraft spheroid rear-arc extra slot cost vs TestAdvancedAerospace capital extra slot cost', () => {
    // DropShip with 13 Medium Lasers in Left Side (13 t total -> 1.5 t) + 1 rear Medium Laser in Left Side (separate arc)
    const dropShip = makeBlk({
      unitType: 'Dropship',
      mappedUnitType: UnitType.DROPSHIP,
      tonnage: 2000,
      motionType: 'Spheroid',
      equipmentByLocation: {
        'Left Side': [
          '(B) Medium Laser',
          ...Array.from({ length: 12 }, () => 'Medium Laser'),
          '(R) (B) Medium Laser',
        ],
      },
    });
    const dsRes = computeAerospacePayload(dropShip);
    expect(dsRes.available).toBe(true);
    if (!dsRes.available) return;
    expect(dsRes.weights.weapon).toBe(14);
    expect(dsRes.weights.extraSlotFireControl).toBe(1.5);
    expect(dsRes.facts.weaponSlotsByArc['Left Side']).toBe(13);
    expect(dsRes.facts.weaponSlotsByArc['Left Side (R)']).toBe(1);

    // WarShip with legacy Front Left Side + Left Broadside aliases and Mass Drivers
    const warShip = makeBlk({
      unitType: 'Warship',
      mappedUnitType: UnitType.WARSHIP,
      tonnage: 500_000,
      equipmentByLocation: {
        Nose: ['(B) HeavyMassDriver', 'HeavyMassDriver', 'HeavyMassDriver'],
        'Left Broadside': ['(B) Naval Laser 55'],
      },
    });
    const wsRes = computeAerospacePayload(warShip);
    expect(wsRes.available).toBe(true);
    if (!wsRes.available) return;
    expect(wsRes.verifier).toBe('TestAdvancedAerospace');
    // 3 * 100,000 + 1,100 = 301,100
    expect(wsRes.weights.weapon).toBe(301_100);
    // 3 Mass Drivers = 30 slots in Nose (20/arc -> excess 1 -> 30,000 t)
    expect(wsRes.weights.extraSlotFireControl).toBe(30_000);
    expect(wsRes.facts.weaponSlotsByArc['Nose']).toBe(30);
    expect(wsRes.facts.weaponSlotsByArc['Left Broadsides']).toBe(1);
  });

  it('excludes F_CARGO from getWeightMiscEquip when internal_bomb quirk is present (TestAero.java:1132-1140)', () => {
    const doc = makeBlk({
      unitType: 'Dropship',
      mappedUnitType: UnitType.DROPSHIP,
      tonnage: 2000,
      quirks: ['internal_bomb'],
      equipmentByLocation: {
        Hull: ['Cargo Container (10 tons)'],
      },
    });
    const result = computeAerospacePayload(doc);
    expect(result.available).toBe(true);
    if (!result.available) return;
    expect(result.weights.miscEquip).toBe(0);
  });

  it('returns discriminated unavailable diagnostics for unresolved tokens, invalid sizes, invalid ammo counts, and missing jumpDriveWeight', () => {
    const unresolved = computeAerospacePayload(
      makeBlk({
        equipmentByLocation: { Nose: ['NonExistentHyperCannon9000'] },
      }),
    );
    expect(unresolved.available).toBe(false);
    if (!unresolved.available) {
      expect(
        unresolved.diagnostics.some((d) => d.code === 'unresolved-equipment'),
      ).toBe(true);
    }

    const badSize = computeAerospacePayload(
      makeBlk({
        unitType: 'Dropship',
        mappedUnitType: UnitType.DROPSHIP,
        tonnage: 2000,
        equipmentByLocation: { Hull: ['MASH Equipment:SIZE:-2'] },
      }),
    );
    expect(badSize.available).toBe(false);
    if (!badSize.available) {
      expect(
        badSize.diagnostics.some((d) => d.code === 'invalid-mount-size'),
      ).toBe(true);
    }

    const badShots = computeAerospacePayload(
      makeBlk({
        unitType: 'Dropship',
        mappedUnitType: UnitType.DROPSHIP,
        tonnage: 2000,
        equipmentByLocation: { Nose: ['IS Ammo LRM-5:abc'] },
      }),
    );
    expect(badShots.available).toBe(false);
    if (!badShots.available) {
      expect(
        badShots.diagnostics.some((d) => d.code === 'invalid-ammo-shots'),
      ).toBe(true);
    }

    const missingDrive = computeAerospacePayload(
      makeBlk({
        unitType: 'Jumpship',
        mappedUnitType: UnitType.JUMPSHIP,
        tonnage: 100_000,
        equipmentByLocation: { Hull: ['SmartRoboticControlSystem'] },
      }),
    );
    expect(missingDrive.available).toBe(false);
    if (!missingDrive.available) {
      expect(
        missingDrive.diagnostics.some(
          (d) => d.code === 'missing-variable-mass-context',
        ),
      ).toBe(true);
    }

    const ambiguous = computeAerospacePayload(
      makeBlk({
        type: 'Unknown',
        equipmentByLocation: { Nose: ['lb-2-x-ac'] },
      }),
    );
    expect(ambiguous.available).toBe(false);
    if (!ambiguous.available) {
      expect(
        ambiguous.diagnostics.some((d) => d.code === 'ambiguous-equipment'),
      ).toBe(true);
    }
  });
});
