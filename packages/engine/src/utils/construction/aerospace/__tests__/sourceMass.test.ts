import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { computeAerospaceSourceMass } from '../sourceMass';

function makeBlk(overrides: Partial<IBlkDocument>): IBlkDocument {
  return {
    blockVersion: 1,
    version: 'MAM0',
    unitType: 'AeroSpaceFighter',
    mappedUnitType: UnitType.AEROSPACE,
    name: 'Test',
    model: 'T-1',
    year: 3050,
    type: 'IS Level 2',
    tonnage: 50,
    safeThrust: 6,
    heatsinks: 10,
    sinkType: 0,
    fuel: 400,
    engineType: 0,
    armorType: 0,
    cockpitType: 0,
    armor: [24, 24, 24, 24],
    equipmentByLocation: {},
    rawTags: {},
    ...overrides,
  };
}

describe('computeAerospaceSourceMass', () => {
  it('rejects malformed drive tags even if the header casing differs', () => {
    const result = computeAerospaceSourceMass(
      makeBlk({
        unitType: 'Warship',
        structuralIntegrity: 15,
        armor: [5, 5, 5, 5, 5, 5],
        lifeBoat: 0,
        escapePod: 0,
        rawTags: { KF_Core: '4oops' },
      }),
    );
    expect(result).toMatchObject({
      available: false,
      reason: expect.stringMatching(/kf_core/i),
    });
  });

  describe('TestAero (AeroSpaceFighter & ConvFighter)', () => {
    it('computes all 11 TestAero additive terms in exact verifier order for a standard ASF', () => {
      // 50t ASF, SafeThrust 6 -> rating 200 Standard Fusion = 8.5t, standard cockpit = 3t,
      // fuel 400 / 80 = 5t, heatsinks 15 - 10 free = 5t, 96 std armor / 16 = 6t,
      // 2x ISLargeLaser = 10t, 1x ISAC10 = 12t, 1x ISAC10 Ammo = 1t -> exact 50.5t
      const doc = makeBlk({
        tonnage: 50,
        safeThrust: 6,
        heatsinks: 15,
        fuel: 400,
        armor: [30, 22, 22, 22],
        equipmentByLocation: {
          Nose: ['ISLargeLaser', 'ISLargeLaser', 'ISAC10', 'ISAC10 Ammo'],
        },
      });

      const result = computeAerospaceSourceMass(doc);
      expect(result.available).toBe(true);
      if (!result.available) return;

      // ConstructionReference.java:99-104 & TestAero.java:1099-1119
      expect(Object.keys(result.terms)).toEqual([
        'getWeightEngine',
        'getWeightControls',
        'getWeightFuel',
        'getWeightHeatSinks',
        'getWeightArmor',
        'getWeightMisc',
        'getWeightMiscEquip',
        'getWeightWeapon',
        'getWeightAmmo',
        'getWeightPowerAmp',
        'getWeightCarryingSpace',
      ]);
      expect(result.terms).toEqual({
        getWeightEngine: 8.5,
        getWeightControls: 3,
        getWeightFuel: 5,
        getWeightHeatSinks: 5,
        getWeightArmor: 6,
        getWeightMisc: 0,
        getWeightMiscEquip: 0,
        getWeightWeapon: 22,
        getWeightAmmo: 1,
        getWeightPowerAmp: 0,
        getWeightCarryingSpace: 0,
      });
      expect(result.exact).toBe(50.5);
      expect(result.rounded).toBe(50.5);
    });

    it('uses getWeightAllocatedArmor instead of getWeightArmor for patchwork ASF', () => {
      // Modeled on Sangihe Shrike-Thrush Nanook.blk (25t, XXL engine, patchwork armor 86 pts -> 5.5t)
      const doc = makeBlk({
        tonnage: 25,
        safeThrust: 12,
        engineType: 3, // XXL Fusion
        heatsinks: 10,
        fuel: 400,
        armorType: 7, // Patchwork
        armor: [24, 21, 21, 20],
        equipmentByLocation: {
          Nose: ['ISMediumLaser', 'ISMediumLaser', 'ISLargeLaser'],
        },
        rawTags: {
          Nose_armor_type: '0',
          'Right Wing_armor_type': '3',
          'Left Wing_armor_type': '3',
          Aft_armor_type: '2',
        },
      });

      const result = computeAerospaceSourceMass(doc);
      expect(result.available).toBe(true);
      if (!result.available) return;

      expect(Object.keys(result.terms)).toContain('getWeightAllocatedArmor');
      expect(Object.keys(result.terms)).not.toContain('getWeightArmor');
      expect(result.terms.getWeightAllocatedArmor).toBe(5.5);
      expect(result.terms.getWeightEngine).toBe(4.5);
      expect(result.terms.getWeightControls).toBe(3);
      expect(result.terms.getWeightFuel).toBe(5);
      expect(result.terms.getWeightHeatSinks).toBe(0);
      expect(result.terms.getWeightWeapon).toBe(7);
      expect(result.exact).toBe(25);
      expect(result.rounded).toBe(25);
    });

    it('computes ConvFighter VSTOL misc, stealth heat-neutral sinks, TAG weapon partition, and ICE power amp', () => {
      // 20t ICE ConvFighter with VSTOL, 2x ISMediumLaser (6 heat total, 2t energy weapons),
      // ISTAG (1t weapon), stealth armor (+10 heat -> 16 heat sinks required, 0 free for ICE),
      // power amp = ceilHalf(0.1 * 2) = 0.5t
      const doc = makeBlk({
        unitType: 'ConvFighter',
        mappedUnitType: UnitType.CONVENTIONAL_FIGHTER,
        tonnage: 20,
        safeThrust: 5, // rating 100 ICE = 6t
        engineType: 1, // ICE
        heatsinks: 0,
        fuel: 320, // 320 / 160 = 2t
        armorType: 22, // Vehicular Stealth (16 pts/t, +10 heat)
        armor: [8, 8, 8, 8], // 32 / 16 = 2t
        equipmentByLocation: {
          Nose: ['ISMediumLaser', 'ISMediumLaser', 'ISTAG'],
        },
        rawTags: { vstol: '1' },
      });

      const result = computeAerospaceSourceMass(doc);
      expect(result.available).toBe(true);
      if (!result.available) return;

      expect(result.terms.getWeightEngine).toBe(6);
      expect(result.terms.getWeightControls).toBe(2);
      expect(result.terms.getWeightFuel).toBe(2);
      expect(result.terms.getWeightHeatSinks).toBe(16);
      expect(result.terms.getWeightArmor).toBe(2);
      expect(result.terms.getWeightMisc).toBe(1); // ceilHalf(0.05 * 20)
      expect(result.terms.getWeightWeapon).toBe(3); // 2x ML + TAG
      expect(result.terms.getWeightPowerAmp).toBe(0.5);
      expect(result.exact).toBe(32.5);
      expect(result.rounded).toBe(32.5);
    });
  });

  describe('TestSmallCraft (SmallCraft & DropShip)', () => {
    it('computes all 12 TestSmallCraft terms in exact order, combining extra-slot fire control and lifeboats in getWeightMisc', () => {
      // Pre-2500 Aerodyne DropShip (year 2485 -> dropshipEngineMultiplier 0.0715)
      // 13 Nose Medium Lasers -> 1 excess slot group = ceilHalf(1 * 13 / 10) = 1.5t extra-slot FC
      // plus 2 lifeboats + 2 escape pods = 28t -> getWeightMisc = 29.5t
      // Also includes legacy LongTomIIICannon transporter (must be excluded from bay refusal and counted as weapon+ammo)
      const doc = makeBlk({
        unitType: 'Dropship',
        mappedUnitType: UnitType.DROPSHIP,
        year: 2485,
        tonnage: 1500,
        motionType: 'Aerodyne',
        safeThrust: 4,
        structuralIntegrity: 12,
        heatsinks: 30,
        fuel: 4000, // 4000 / 50 = 80t * 1.02 = 81.6 -> 82t
        armorType: 41,
        armor: [100, 100, 100, 100],
        designType: 1,
        lifeBoat: 2,
        escapePod: 2,
        transporters: [
          'LongTomIIICannon',
          'cargobay:100:1:1',
          'crewquarters:70:0',
        ],
        equipmentByLocation: {
          Nose: Array.from({ length: 13 }, () => 'ISMediumLaser'),
        },
        rawTags: {},
      });

      const result = computeAerospaceSourceMass(doc);
      expect(result.available).toBe(true);
      if (!result.available) return;

      // ConstructionReference.java:90-93 & TestSmallCraft.java:837-855
      expect(Object.keys(result.terms)).toEqual([
        'getWeightStructure',
        'getWeightEngine',
        'getWeightControls',
        'getWeightFuel',
        'getWeightHeatSinks',
        'getWeightArmor',
        'getWeightMisc',
        'getWeightMiscEquip',
        'getWeightWeapon',
        'getWeightAmmo',
        'getWeightCarryingSpace',
        'getWeightQuarters',
      ]);
      expect(result.terms.getWeightStructure).toBe(90); // 1500 * 12 / 200
      expect(result.terms.getWeightEngine).toBe(429); // 1500 * 4 * 0.0715
      expect(result.terms.getWeightControls).toBe(12); // ceil(1500 * 0.0075)
      expect(result.terms.getWeightFuel).toBe(82);
      expect(result.terms.getWeightHeatSinks).toBe(9); // 30 - floor(429/20 = 21)
      // LongTomIIICannon adds ISLongTom (30t) to Nose -> 14 Nose weapons (13 ML + 1 LongTom = 43t)
      // excess = floor((14 - 1) / 12) = 1 -> ceilHalf(43 / 10) = 4.5t + 28t lifeboats = 32.5t
      expect(result.terms.getWeightMisc).toBe(32.5);
      expect(result.terms.getWeightWeapon).toBe(43);
      expect(result.terms.getWeightAmmo).toBe(25); // ISLongTomAmmo:125 -> 25 bins * 1t
      expect(result.terms.getWeightCarryingSpace).toBe(100);
      expect(result.terms.getWeightQuarters).toBe(70);
      expect(result.exact).toBeCloseTo(
        Object.values(result.terms).reduce((a, b) => a + b, 0),
        12,
      );
      expect(result.rounded).toBe(Math.ceil(result.exact * 2) / 2);
    });
  });

  describe('TestAdvancedAerospace (JumpShip, WarShip & SpaceStation)', () => {
    it('computes all 18 TestAdvancedAerospace terms in exact order, decouples SpaceStation armor_type=40 from primitive, and applies standard final rounding', () => {
      // Modeled on Pressurized Yard - Small (2200).blk:
      // 50,000t SpaceStation with armor_type=40 (NOT primitive because kf_core=NONE),
      // 100m grav deck = 100t (strict < 100 boundary), liquidcargobay producing fractional tons
      const doc = makeBlk({
        unitType: 'SpaceStation',
        mappedUnitType: UnitType.SPACE_STATION,
        year: 2200,
        tonnage: 50000,
        structuralIntegrity: 40,
        heatsinks: 100,
        fuel: 500, // 500 / 10 = 50t + nextTon(1) = 51t
        armorType: 40,
        armor: [5, 5, 5, 5, 5, 5], // 30 pts - 6*4 = 6 pts / 0.8 = 7.5t (no 0.66 divisor!)
        lifeBoat: 2,
        escapePod: 2,
        transporters: [
          'liquidcargobay:10:1:1', // 10 / 0.91 = 10.989010989... -> rounds to .0 or .5 via roundStandardConstructionMass
          'crewquarters:70:0',
        ],
        equipmentByLocation: {},
        rawTags: {
          grav_decks: '100',
          sail: '0',
        },
      });

      const result = computeAerospaceSourceMass(doc);
      expect(result.available).toBe(true);
      if (!result.available) return;

      // ConstructionReference.java:83-87 & TestAdvancedAerospace.java:982-1006
      expect(Object.keys(result.terms)).toEqual([
        'getWeightStructure',
        'getWeightEngine',
        'getWeightKFDrive',
        'getWeightLFBattery',
        'getWeightSail',
        'getWeightControls',
        'getWeightFuel',
        'getWeightHeatSinks',
        'getWeightArmor',
        'getWeightFireControl',
        'getWeightMiscEquip',
        'getWeightWeapon',
        'getWeightAmmo',
        'getWeightCarryingSpace',
        'getWeightHardpoints',
        'getWeightQuarters',
        'getWeightGravDecks',
        'getWeightLifeBoats',
      ]);
      expect(result.terms.getWeightStructure).toBe(500);
      expect(result.terms.getWeightEngine).toBe(600);
      expect(result.terms.getWeightKFDrive).toBe(0);
      expect(result.terms.getWeightSail).toBe(0);
      expect(result.terms.getWeightControls).toBe(50);
      expect(result.terms.getWeightFuel).toBe(51);
      expect(result.terms.getWeightArmor).toBe(7.5);
      expect(result.terms.getWeightGravDecks).toBe(100);
      expect(result.terms.getWeightLifeBoats).toBe(28);
      expect(result.terms.getWeightCarryingSpace).toBeCloseTo(10 / 0.91, 12);
      expect(result.terms.getWeightQuarters).toBe(70);
      // Verify standard final rounding (round to kg, then ceil to half ton)
      expect(result.rounded).toBe(
        Math.ceil((Math.round(result.exact * 1000) / 1000) * 2) / 2,
      );
      expect(result.rounded - result.exact).toBeLessThan(0.5);
    });

    it('uses roundStandardConstructionMass kg-round before half-ton ceil (sub-500g noise does not round up)', () => {
      // liquidcargobay:0.000364 -> 0.000364 / 0.91 = 0.0004t (400g)
      // TestEntity.java:997-1001: round(exact, KILO) strips 400g -> integer half-ton, does NOT bump by +0.5t
      const doc = makeBlk({
        unitType: 'SpaceStation',
        mappedUnitType: UnitType.SPACE_STATION,
        year: 3050,
        tonnage: 50000,
        structuralIntegrity: 40,
        heatsinks: 0,
        fuel: 0,
        armorType: 41,
        armor: [4, 4, 4, 4, 4, 4], // 24 - 24 = 0t
        lifeBoat: 0,
        escapePod: 0,
        transporters: ['liquidcargobay:0.000364:1:1'],
        equipmentByLocation: {},
        rawTags: { sail: '0' },
      });

      const result = computeAerospaceSourceMass(doc);
      expect(result.available).toBe(true);
      if (!result.available) return;

      expect(result.exact).toBeCloseTo(1150.0004, 12);
      expect(result.rounded).toBe(1150);
    });

    it('passes jumpDriveWeight into payload for WarShip primitive drive, LF battery, hardpoints, and exact Java summation order', () => {
      const doc = makeBlk({
        unitType: 'Warship',
        mappedUnitType: UnitType.WARSHIP,
        year: 2250,
        tonnage: 100000,
        safeThrust: 2,
        structuralIntegrity: 50,
        heatsinks: 1000,
        fuel: 1000,
        armorType: 40,
        armor: [10, 10, 10, 10, 10, 10], // 60 pts, primitive /0.66 -> ceil(90.91)=91 - 30 = 61 / 0.8 = 76.25 -> 76.5t
        lifeBoat: 4,
        escapePod: 6,
        transporters: ['dockingcollar', 'liquidcargobay:10:1:1'],
        equipmentByLocation: {
          Hull: ['ISSmartRoboticControlSystem'],
        },
        rawTags: {
          kf_core: '4',
          jump_range: '15',
          'lithium-fusion': '1',
          docking_collar: '2',
          sail: '1',
          grav_decks: '50 300',
        },
      });

      const result = computeAerospaceSourceMass(doc);
      expect(result.available).toBe(true);
      if (!result.available) return;

      // kfDrive = ceil(100000 * (0.05 + 0.03 * 15)) = 50000t
      expect(result.terms.getWeightKFDrive).toBe(50000);
      expect(result.terms.getWeightLFBattery).toBe(1000);
      expect(result.terms.getWeightHardpoints).toBe(3000); // 1 transporter + 2 legacy
      expect(result.terms.getWeightGravDecks).toBe(550); // 50 (<100) + 500 (>250)
      expect(result.terms.getWeightLifeBoats).toBe(70); // (4 + 6) * 7
      expect(result.terms.getWeightArmor).toBe(76.5);
      // ISSmartRoboticControlSystem on WarShip requires jumpDriveWeight ((100000 - 50000) * 0.1 = 5000t)
      expect(result.terms.getWeightMiscEquip).toBe(5000);

      // Verify exact IEEE-754 summation order matches TestAdvancedAerospace.calculateWeightExact (982-1006)
      let orderedSum = 0;
      orderedSum += result.terms.getWeightStructure;
      orderedSum += result.terms.getWeightEngine;
      orderedSum += result.terms.getWeightKFDrive;
      orderedSum += result.terms.getWeightLFBattery;
      orderedSum += result.terms.getWeightSail;
      orderedSum += result.terms.getWeightControls;
      orderedSum += result.terms.getWeightFuel;
      orderedSum += result.terms.getWeightHeatSinks;
      orderedSum += result.terms.getWeightArmor;
      orderedSum += result.terms.getWeightFireControl;
      orderedSum += result.terms.getWeightMiscEquip;
      orderedSum += result.terms.getWeightWeapon;
      orderedSum += result.terms.getWeightAmmo;
      orderedSum += result.terms.getWeightCarryingSpace;
      orderedSum += result.terms.getWeightHardpoints;
      orderedSum += result.terms.getWeightQuarters;
      orderedSum += result.terms.getWeightGravDecks;
      orderedSum += result.terms.getWeightLifeBoats;
      expect(result.exact).toBe(orderedSum);
    });
  });

  describe('Exclusions & honest bad/changed input handling', () => {
    it('excludes FixedWingSupport explicitly', () => {
      const doc = makeBlk({
        unitType: 'FixedWingSupport',
        mappedUnitType: UnitType.CONVENTIONAL_FIGHTER,
      });
      const result = computeAerospaceSourceMass(doc);
      expect(result.available).toBe(false);
      if (result.available) return;
      expect(result.reason).toMatch(/FixedWingSupport/i);
    });

    it('reports unresolved payload token and preserves independent resolved terms', () => {
      const doc = makeBlk({
        equipmentByLocation: {
          Nose: ['ISUnknownBlaster999'],
        },
      });
      const result = computeAerospaceSourceMass(doc);
      expect(result.available).toBe(false);
      if (result.available) return;
      expect(result.unresolved).toEqual(['ISUnknownBlaster999']);
      expect(result.terms?.getWeightEngine).toBe(8.5);
      expect(result.terms?.getWeightArmor).toBe(6);
      expect(result.terms?.getWeightWeapon).toBeUndefined();
    });

    it('reports unresolved transporter bay and preserves independent resolved terms', () => {
      const doc = makeBlk({
        transporters: ['unknownbay:10:1:1'],
      });
      const result = computeAerospaceSourceMass(doc);
      expect(result.available).toBe(false);
      if (result.available) return;
      expect(result.unresolved).toEqual(['unknownbay:10:1:1']);
      expect(result.terms?.getWeightEngine).toBe(8.5);
      expect(result.terms?.getWeightCarryingSpace).toBeUndefined();
    });

    it('refuses invalid cockpitType on ASF instead of falling back to Standard 3t', () => {
      const doc = makeBlk({ cockpitType: 99 });
      const result = computeAerospaceSourceMass(doc);
      expect(result.available).toBe(false);
      if (result.available) return;
      expect(result.reason).toMatch(/cockpit/i);
      expect(result.terms?.getWeightControls).toBeUndefined();
    });

    it('refuses invalid kf_core on WarShip instead of fabricating 0t KF drive', () => {
      const doc = makeBlk({
        unitType: 'Warship',
        mappedUnitType: UnitType.WARSHIP,
        tonnage: 100000,
        safeThrust: 2,
        structuralIntegrity: 50,
        heatsinks: 100,
        fuel: 100,
        armorType: 41,
        armor: [10, 10, 10, 10, 10, 10],
        lifeBoat: 1,
        escapePod: 1,
        rawTags: { kf_core: '9' },
      });
      const result = computeAerospaceSourceMass(doc);
      expect(result.available).toBe(false);
      if (result.available) return;
      expect(result.reason).toMatch(/kf_core/i);
      expect(result.terms?.getWeightKFDrive).toBeUndefined();
    });

    it('refuses missing structuralIntegrity on DropShip without fabricating 0t structure', () => {
      const doc = makeBlk({
        unitType: 'Dropship',
        mappedUnitType: UnitType.DROPSHIP,
        tonnage: 1500,
        motionType: 'Aerodyne',
        safeThrust: 4,
        structuralIntegrity: undefined,
        heatsinks: 20,
        fuel: 500,
        armorType: 41,
        armor: [50, 50, 50, 50],
        lifeBoat: 1,
        escapePod: 1,
      });
      const result = computeAerospaceSourceMass(doc);
      expect(result.available).toBe(false);
      if (result.available) return;
      expect(result.reason).toMatch(/structural_integrity/i);
      expect(result.terms?.getWeightStructure).toBeUndefined();
    });

    it('refuses negative fuel, negative heatsinks, or malformed grav_decks', () => {
      expect(computeAerospaceSourceMass(makeBlk({ fuel: -5 })).available).toBe(
        false,
      );
      expect(
        computeAerospaceSourceMass(makeBlk({ heatsinks: -1 })).available,
      ).toBe(false);
      const badGrav = makeBlk({
        unitType: 'SpaceStation',
        mappedUnitType: UnitType.SPACE_STATION,
        tonnage: 50000,
        structuralIntegrity: 40,
        heatsinks: 10,
        fuel: 100,
        armorType: 41,
        armor: [5, 5, 5, 5, 5, 5],
        lifeBoat: 0,
        escapePod: 0,
        rawTags: { grav_decks: '100 bogus' },
      });
      expect(computeAerospaceSourceMass(badGrav).available).toBe(false);
    });

    it('refuses ASF F_CARGO equipment honestly until CargoBay synthesis is exposed', () => {
      const doc = makeBlk({
        quirks: ['internal_bomb'],
        equipmentByLocation: {
          Fuselage: ['ISCargo:SIZE:5'],
        },
      });
      const result = computeAerospaceSourceMass(doc);
      expect(result.available).toBe(false);
      if (result.available) return;
      expect(result.reason).toMatch(/F_CARGO|CargoBay/i);
      expect(result.terms?.getWeightCarryingSpace).toBeUndefined();
      expect(result.terms?.getWeightMiscEquip).toBeUndefined();
    });
  });
});
