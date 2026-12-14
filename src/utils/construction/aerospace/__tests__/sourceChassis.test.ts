/**
 * Pinned MegaMek 48fcb2f64 source-driven aerospace/capital chassis, drive,
 * controls, structure, fuel, and grav-deck owner tests.
 */

import { EngineType } from '@/types/construction/EngineType';

import {
  capitalDriveWeight,
  capitalGravDeckWeight,
  capitalLFBatteryWeight,
  capitalSailWeight,
  verifierCapitalDriveWeight,
} from '../capitalStructure';
import {
  aerospaceFuelPointsPerTon,
  aerospaceFuelWeight,
} from '../fuelCalculations';
import { aerospaceStructureTons } from '../siCalculations';
import {
  aerospaceControlsTons,
  computeAerospaceSourceChassis,
  isAerospaceSourcePrimitive,
  resolveAerospaceChassisFamily,
  type AerospaceChassisSource,
} from '../sourceChassis';

const baseSource = (
  overrides: Partial<AerospaceChassisSource> = {},
): AerospaceChassisSource => ({
  unitType: 'AeroSpaceFighter',
  tonnage: 50,
  year: 3050,
  type: 'IS Level 2',
  rawTags: {},
  ...overrides,
});

describe('resolveAerospaceChassisFamily', () => {
  it.each([
    ['Aero', 'aerospaceFighter'],
    ['AeroSpaceFighter', 'aerospaceFighter'],
    ['ConvFighter', 'conventionalFighter'],
    ['ConventionalFighter', 'conventionalFighter'],
    ['SmallCraft', 'smallCraft'],
    ['Dropship', 'dropShip'],
    ['DropShip', 'dropShip'],
    ['Jumpship', 'jumpShip'],
    ['Warship', 'warShip'],
    ['SpaceStation', 'spaceStation'],
    ['Space Station', 'spaceStation'],
  ] as const)('maps BLK unitType %s to %s', (unitType, expected) => {
    expect(resolveAerospaceChassisFamily(unitType)).toBe(expected);
  });

  it.each(['constructor', '__proto__', 'Aero123'])(
    'rejects unknown BLK type %s',
    (name) => {
      expect(resolveAerospaceChassisFamily(name)).toBeUndefined();
    },
  );

  it('explicitly excludes FixedWingSupport and unknown types', () => {
    expect(resolveAerospaceChassisFamily('FixedWingSupport')).toBeUndefined();
    expect(resolveAerospaceChassisFamily('Tank')).toBeUndefined();
  });
});

describe('isAerospaceSourcePrimitive (hierarchy-specific predicates)', () => {
  it('uses case-insensitive BLK tags when determining the drive core', () => {
    expect(
      isAerospaceSourcePrimitive(
        baseSource({ unitType: 'Warship', rawTags: { KF_Core: '4' } }),
      ),
    ).toBe(true);
  });

  // Aero.java:2513-2515 (COCKPIT_PRIMITIVE = 3)
  it('uses cockpitType === 3 for AeroSpaceFighter, ignoring armorType 39/40', () => {
    expect(
      isAerospaceSourcePrimitive(baseSource({ cockpitType: 3, armorType: 0 })),
    ).toBe(true);
    expect(
      isAerospaceSourcePrimitive(baseSource({ cockpitType: 0, armorType: 39 })),
    ).toBe(false);
  });

  // BLKConvFighterFile never reads cockpit_type (stays Aero.COCKPIT_STANDARD = 0).
  it('returns false for ConvFighter even if raw cockpitType is 3', () => {
    expect(
      isAerospaceSourcePrimitive(
        baseSource({ unitType: 'ConvFighter', cockpitType: 3, armorType: 40 }),
      ),
    ).toBe(false);
  });

  // SmallCraft.java:153-155 (T_ARMOR_PRIMITIVE_AERO = 40)
  it('uses armorType === 40 for SmallCraft and DropShip', () => {
    expect(
      isAerospaceSourcePrimitive(
        baseSource({ unitType: 'SmallCraft', armorType: 40 }),
      ),
    ).toBe(true);
    expect(
      isAerospaceSourcePrimitive(
        baseSource({ unitType: 'Dropship', armorType: 40 }),
      ),
    ).toBe(true);
    expect(
      isAerospaceSourcePrimitive(
        baseSource({ unitType: 'Dropship', armorType: 41, year: 2485 }),
      ),
    ).toBe(false);
  });

  // Jumpship.java:1232-1234 (DRIVE_CORE_PRIMITIVE = 4)
  it('uses driveCoreType === 4 for capital ships, NOT armorType === 40', () => {
    // Space Station with armor_type=40 (Pressurized Yard - Small (2200)): driveCore=NONE -> non-primitive
    expect(
      isAerospaceSourcePrimitive(
        baseSource({
          unitType: 'SpaceStation',
          armorType: 40,
          rawTags: { kf_core: '4' }, // BLKSpaceStationFile ignores kf_core
        }),
      ),
    ).toBe(false);
    // JumpShip: BLKJumpshipFile ignores kf_core (always DRIVE_CORE_STANDARD = 0)
    expect(
      isAerospaceSourcePrimitive(
        baseSource({
          unitType: 'Jumpship',
          armorType: 40,
        }),
      ),
    ).toBe(false);
    // WarShip: BLKWarshipFile reads kf_core (4 => primitive, default 1 => non-primitive)
    expect(
      isAerospaceSourcePrimitive(
        baseSource({
          unitType: 'Warship',
          armorType: 41,
          rawTags: { kf_core: '4' },
        }),
      ),
    ).toBe(true);
    expect(
      isAerospaceSourcePrimitive(
        baseSource({
          unitType: 'Warship',
          armorType: 40,
          rawTags: {},
        }),
      ),
    ).toBe(false);
  });
});

describe('aerospaceStructureTons (TestAero.java:1202-1223)', () => {
  it('returns 0 for Aerospace Fighters and Conventional Fighters', () => {
    expect(aerospaceStructureTons({ family: 'aerospaceFighter' })).toBe(0);
    expect(aerospaceStructureTons({ family: 'conventionalFighter' })).toBe(0);
  });

  it('computes aerodyne (/200) and spheroid (/500) structure for SmallCraft and DropShip', () => {
    expect(
      aerospaceStructureTons({
        family: 'smallCraft',
        tonnage: 150,
        structuralIntegrity: 10,
        spheroid: false,
      }),
    ).toBe(7.5);
    expect(
      aerospaceStructureTons({
        family: 'dropShip',
        tonnage: 1500,
        structuralIntegrity: 12,
        spheroid: true,
      }),
    ).toBe(36);
    expect(
      aerospaceStructureTons({
        family: 'dropShip',
        tonnage: 1900,
        structuralIntegrity: 11,
        spheroid: false,
      }),
    ).toBe(104.5);
  });

  it('computes SpaceStation (/100), WarShip (si*t/1000), and JumpShip (/150) rounded up to half ton', () => {
    expect(
      aerospaceStructureTons({ family: 'spaceStation', tonnage: 50000 }),
    ).toBe(500);
    expect(
      aerospaceStructureTons({
        family: 'warShip',
        tonnage: 700000,
        structuralIntegrity: 20,
      }),
    ).toBe(14000);
    expect(
      aerospaceStructureTons({ family: 'jumpShip', tonnage: 100000 }),
    ).toBe(667); // 666.666... -> 667.0
    expect(
      aerospaceStructureTons({ family: 'jumpShip', tonnage: 150050 }),
    ).toBe(1000.5); // 1000.333... -> 1000.5
  });
});

describe('aerospaceControlsTons (TestAero/TestSmallCraft/TestAdvancedAerospace)', () => {
  // TestAero.java:523-541
  it('computes fighter controls by cockpit type and ConvFighter 10% rounded to half ton', () => {
    expect(
      aerospaceControlsTons({ family: 'aerospaceFighter', cockpitType: 0 }),
    ).toBe(3);
    expect(
      aerospaceControlsTons({ family: 'aerospaceFighter', cockpitType: 1 }),
    ).toBe(2);
    expect(
      aerospaceControlsTons({ family: 'aerospaceFighter', cockpitType: 2 }),
    ).toBe(6);
    expect(
      aerospaceControlsTons({ family: 'aerospaceFighter', cockpitType: 3 }),
    ).toBe(5);
    expect(
      aerospaceControlsTons({ family: 'conventionalFighter', tonnage: 20 }),
    ).toBe(2);
    expect(
      aerospaceControlsTons({ family: 'conventionalFighter', tonnage: 32.5 }),
    ).toBe(3.5); // 3.25 rounds to 3.5
  });

  // TestSmallCraft.java:254-270,290-306,361-370
  it.each([
    ['smallCraft', 200, false, 2315, 1.5], // non-primitive uses 2500 (0.0075 * 200 = 1.5)
    ['smallCraft', 200, true, 2500, 1.5],
    ['smallCraft', 200, true, 2400, 2], // 0.00825 * 200 = 1.65 -> 2.0
    ['smallCraft', 200, true, 2300, 2], // 0.00975 * 200 = 1.95 -> 2.0
    ['smallCraft', 200, true, 2251, 2.5], // 0.01125 * 200 = 2.25 -> 2.5
    ['smallCraft', 200, true, 2201, 3], // 0.01275 * 200 = 2.55 -> 3.0
    ['smallCraft', 200, true, 2151, 2.5], // 0.01245 * 200 = 2.49 -> 2.5 (MegaMek pinned anomaly!)
    ['smallCraft', 200, true, 2150, 3.5], // 0.01575 * 200 = 3.15 -> 3.5
    ['dropShip', 1500, false, 2485, 12], // Gaajian: non-primitive uses 2500 -> ceil(11.25) = 12
    ['dropShip', 5000, true, 2315, 49], // Mingo: ceil(5000 * 0.00975) = ceil(48.75) = 49
    ['dropShip', 1000, true, 2499, 9], // 0.009 * 1000 = 9
    ['dropShip', 1000, true, 2351, 9],
    ['dropShip', 1000, true, 2350, 10], // 0.00975 * 1000 = 9.75 -> 10
    ['dropShip', 1000, true, 2251, 11], // 0.0105 * 1000 = 10.5 -> 11
    ['dropShip', 1000, true, 2201, 12], // 0.0120 * 1000 = 12
    ['dropShip', 1000, true, 2151, 14], // 0.0135 * 1000 = 13.5 -> 14
    ['dropShip', 1000, true, 2150, 15], // 0.015 * 1000 = 15
  ] as const)(
    '%s tonnage=%s primitive=%s year=%s controls=%s t',
    (family, tonnage, primitive, originalBuildYear, expected) => {
      expect(
        aerospaceControlsTons({
          family,
          tonnage,
          primitive,
          originalBuildYear,
        }),
      ).toBe(expected);
    },
  );

  // TestAdvancedAerospace.java:361-388
  it.each([
    ['spaceStation', 50000, false, 2200, 50],
    ['jumpShip', 100000, false, 2700, 250],
    ['warShip', 700000, true, 2310, 1750], // >=2300: 0.0025
    ['warShip', 100000, true, 2251, 275], // 2251..2299: 0.00275
    ['warShip', 100000, true, 2201, 350], // 2201..2250: 0.0035
    ['warShip', 100000, true, 2151, 500], // 2151..2200: 0.005
    ['warShip', 100000, true, 2148, 625], // Aquilla (<2151: 0.00625)
  ] as const)(
    'capital %s tonnage=%s primitive=%s year=%s controls=%s t',
    (family, tonnage, primitive, originalBuildYear, expected) => {
      expect(
        aerospaceControlsTons({
          family,
          tonnage,
          primitive,
          originalBuildYear,
        }),
      ).toBe(expected);
    },
  );
});

describe('aerospaceFuelPointsPerTon & aerospaceFuelWeight', () => {
  it('computes fighter and conventional fighter fuel without pump surcharge', () => {
    expect(aerospaceFuelPointsPerTon({ family: 'aerospaceFighter' })).toBe(80);
    expect(aerospaceFuelPointsPerTon({ family: 'conventionalFighter' })).toBe(
      160,
    );
    expect(
      aerospaceFuelWeight({ family: 'aerospaceFighter', fuelPoints: 400 }),
    ).toBe(5);
    expect(
      aerospaceFuelWeight({ family: 'conventionalFighter', fuelPoints: 320 }),
    ).toBe(2);
  });

  it('computes SmallCraft primitive fuel factors and 2% Ceil.HALF_TON pump', () => {
    expect(
      aerospaceFuelPointsPerTon({
        family: 'smallCraft',
        tonnage: 150,
        primitive: true,
        originalBuildYear: 2331,
      }),
    ).toBeCloseTo(80 / 1.4, 9);
    // Non-primitive pre-2500 SmallCraft does NOT apply primitive factor
    expect(
      aerospaceFuelPointsPerTon({
        family: 'smallCraft',
        tonnage: 150,
        primitive: false,
        originalBuildYear: 2331,
      }),
    ).toBe(80);
    // 100t fuel -> 100 * 1.02 = 102t
    expect(
      aerospaceFuelWeight({
        family: 'smallCraft',
        tonnage: 150,
        fuelPoints: 8000,
        primitive: false,
        originalBuildYear: 3050,
      }),
    ).toBe(102);
  });

  it('computes DropShip tonnage brackets, distinct primitive fuel factors, and 2% pump', () => {
    // Dropship.java:347-370 tonnage brackets
    expect(
      aerospaceFuelPointsPerTon({
        family: 'dropShip',
        tonnage: 300,
        primitive: false,
        originalBuildYear: 3050,
      }),
    ).toBe(80);
    expect(
      aerospaceFuelPointsPerTon({
        family: 'dropShip',
        tonnage: 1500,
        primitive: false,
        originalBuildYear: 2485,
      }),
    ).toBe(50);
    expect(
      aerospaceFuelPointsPerTon({
        family: 'dropShip',
        tonnage: 40000,
        primitive: false,
        originalBuildYear: 3050,
      }),
    ).toBe(10);
    // Dropship.java:399-416: 2251..2350 is 1.4 (distinct from SmallCraft!)
    expect(
      aerospaceFuelPointsPerTon({
        family: 'dropShip',
        tonnage: 5000,
        primitive: true,
        originalBuildYear: 2315,
      }),
    ).toBeCloseTo(30 / 1.4, 9);
    // Mingo: 5000t, year=2315, primitive, fuel=8571 -> 400t base -> 408t with pump
    expect(
      aerospaceFuelWeight({
        family: 'dropShip',
        tonnage: 5000,
        fuelPoints: 8571,
        primitive: true,
        originalBuildYear: 2315,
      }),
    ).toBe(408);
    // Gaajian: 1500t, year=2485, non-primitive, fuel=5000 -> 100t base -> 102t
    expect(
      aerospaceFuelWeight({
        family: 'dropShip',
        tonnage: 1500,
        fuelPoints: 5000,
        primitive: false,
        originalBuildYear: 2485,
      }),
    ).toBe(102);
  });

  it('computes capital fuel brackets, primitive factors, and RoundWeight.nextTon 2% pump', () => {
    // Conestoga: 700kt, primitive, year=2310 (>=2300 factor 1.0), fuel=12500 -> 5000 + 100 = 5100
    expect(
      aerospaceFuelWeight({
        family: 'warShip',
        tonnage: 700000,
        fuelPoints: 12500,
        primitive: true,
        originalBuildYear: 2310,
      }),
    ).toBe(5100);
    // Aquilla: 100kt (<110kt => 10 ppt), primitive, year=2148 (<2151 => 2.0), fuel=12500 -> 2500 + 50 = 2550
    expect(
      aerospaceFuelWeight({
        family: 'warShip',
        tonnage: 100000,
        fuelPoints: 12500,
        primitive: true,
        originalBuildYear: 2148,
      }),
    ).toBe(2550);
    // Space Station 50kt, fuel=1000, non-primitive -> 100 + 2 = 102
    expect(
      aerospaceFuelWeight({
        family: 'spaceStation',
        tonnage: 50000,
        fuelPoints: 1000,
        primitive: false,
        originalBuildYear: 2200,
      }),
    ).toBe(102);
    // Gram-truncation check: 700 * 0.02 = 14.0; 150.5 * 0.02 = 3.01 -> nextTon = 4 -> 154.5
    expect(
      aerospaceFuelWeight({
        family: 'jumpShip',
        tonnage: 100000,
        fuelPoints: 1505,
        primitive: false,
        originalBuildYear: 3050,
      }),
    ).toBe(154.5);
  });
});

describe('capitalStructure drive, LF, sail, and grav deck owners', () => {
  it('computes KF drive weight for all drive cores including primitive jumpRange', () => {
    expect(capitalDriveWeight(700000, 4, 20)).toBe(455000); // Conestoga
    expect(capitalDriveWeight(100000, 4, 15)).toBe(50000); // Aquilla
    expect(capitalDriveWeight(50000, 3, 30)).toBe(0); // SpaceStation NONE
    expect(capitalDriveWeight(100000, 0, 30)).toBe(95000); // JumpShip standard
    expect(capitalDriveWeight(920000, 1, 30)).toBe(416300); // WarShip compact
  });

  // MegaMek 48fcb2f64: Jumpship.java:89-98,849-855; TestAdvancedAerospace.java:402-404.
  it('guards primitive KF drive whole-ton ceiling against binary64 noise while preserving real excess', () => {
    // 50000 * (0.05 + 0.03 * 3) = 7000.000000000001 in binary64 -> exact 7000 t
    expect(capitalDriveWeight(50000, 4, 3)).toBe(7000);
    // 50000 * (0.05 + 0.03 * 17) = 28000.000000000004 -> exact 28000 t
    expect(capitalDriveWeight(50000, 4, 17)).toBe(28000);
    // 50000 * (0.05 + 0.03 * 18) = 29500.000000000004 -> exact 29500 t
    expect(capitalDriveWeight(50000, 4, 18)).toBe(29500);
    // 250000 * (0.05 + 0.03 * 21) = 170000.00000000003 -> exact 170000 t
    expect(capitalDriveWeight(250000, 4, 21)).toBe(170000);

    // Real small positive excess and genuine rule steps must still round up
    expect(capitalDriveWeight(50000.001, 4, 3)).toBe(7001);
    expect(capitalDriveWeight(50001, 4, 3)).toBe(7001);
    expect(capitalDriveWeight(50000, 4, 4)).toBe(8500);
    expect(Number.isNaN(capitalDriveWeight(Number.NaN, 4, 3))).toBe(true);
    expect(Object.is(capitalDriveWeight(0, 4, 3), -0)).toBe(false);

    // Diagnostic counterpart preserves pinned Java Jumpship.java:849-855 raw Math.ceil
    expect(verifierCapitalDriveWeight(50000, 4, 3)).toBe(7001);
    expect(verifierCapitalDriveWeight(50000, 4, 17)).toBe(28001);
    expect(verifierCapitalDriveWeight(700000, 4, 20)).toBe(455000);
    expect(verifierCapitalDriveWeight(100000, 4, 15)).toBe(50000);
  });

  it('computes LF battery weight as 1% of tonnage when installed', () => {
    expect(capitalLFBatteryWeight(200000, true)).toBe(2000);
    expect(capitalLFBatteryWeight(200000, false)).toBe(0);
  });

  it('computes jump sail weight across WarShip, JumpShip/Station, and primitive year bands', () => {
    expect(
      capitalSailWeight({
        family: 'warShip',
        tonnage: 700000,
        hasSail: true,
        primitive: true,
        originalBuildYear: 2310,
      }),
    ).toBe(65); // Conestoga
    expect(
      capitalSailWeight({
        family: 'warShip',
        tonnage: 100000,
        hasSail: false,
        primitive: true,
        originalBuildYear: 2148,
      }),
    ).toBe(0); // Aquilla (sail=0)
    expect(
      capitalSailWeight({
        family: 'warShip',
        tonnage: 100000,
        hasSail: true,
        primitive: true,
        originalBuildYear: 2229,
      }),
    ).toBe(350); // <2230: ceil(100000/2000) + 300
    expect(
      capitalSailWeight({
        family: 'warShip',
        tonnage: 100000,
        hasSail: true,
        primitive: true,
        originalBuildYear: 2259,
      }),
    ).toBe(175); // <2260: ceil(100000/4000) + 150
    expect(
      capitalSailWeight({
        family: 'warShip',
        tonnage: 100000,
        hasSail: true,
        primitive: true,
        originalBuildYear: 2299,
      }),
    ).toBe(88); // <2300: ceil(100000/8000) + 75 = 13 + 75
    expect(
      capitalSailWeight({
        family: 'jumpShip',
        tonnage: 150000,
        hasSail: true,
        primitive: false,
        originalBuildYear: 2850,
      }),
    ).toBe(50); // ceil(150000/7500) + 30
    expect(
      capitalSailWeight({
        family: 'spaceStation',
        tonnage: 150000,
        hasSail: true,
        primitive: false,
        originalBuildYear: 2850,
      }),
    ).toBe(50); // SpaceStation with sail uses JumpShip formula
  });

  // Jumpship.java:85-87,449-496: standard < 100, large 100..250, huge > 250
  it('computes grav deck weight using strict < 100 boundary and legacy count tags', () => {
    expect(capitalGravDeckWeight([99])).toBe(50);
    expect(capitalGravDeckWeight([100])).toBe(100); // Pressurized Yard - Small (2200)
    expect(capitalGravDeckWeight([250, 250, 250, 250])).toBe(400); // Conestoga
    expect(capitalGravDeckWeight([251])).toBe(500);
    expect(
      capitalGravDeckWeight([95], { standard: 1, large: 2, huge: 1 }),
    ).toBe(50 + 50 + 200 + 500);
  });
});

describe('computeAerospaceSourceChassis (composable IBlkDocument owner)', () => {
  it('computes TestAero Aerospace Fighter (Nanook)', () => {
    const result = computeAerospaceSourceChassis(
      baseSource({
        unitType: 'AeroSpaceFighter',
        tonnage: 25,
        safeThrust: 12,
        engineType: 3, // XXL
        cockpitType: 0,
        heatsinks: 10,
        fuel: 400,
        armorType: 7,
      }),
    );
    expect(result).toEqual({
      verifier: 'TestAero',
      family: 'aerospaceFighter',
      primitive: false,
      originalBuildYear: 3050,
      engineType: EngineType.XXL,
      structure: 0,
      engine: 4.5,
      controls: 3,
      fuel: 5,
      freeHeatSinks: 10,
      vstolMisc: 0,
    });
  });

  it('computes TestAero ConvFighter with VSTOL and ICE (0 free sinks)', () => {
    const result = computeAerospaceSourceChassis(
      baseSource({
        unitType: 'ConvFighter',
        tonnage: 20,
        safeThrust: 6,
        engineType: 1, // ICE: rating 120 -> fusion 4t -> ICE 8t
        fuel: 320,
        rawTags: { vstol: '1' },
      }),
    );
    expect(result).toEqual({
      verifier: 'TestAero',
      family: 'conventionalFighter',
      primitive: false,
      originalBuildYear: 3050,
      engineType: EngineType.ICE,
      structure: 0,
      engine: 8,
      controls: 2,
      fuel: 2,
      freeHeatSinks: 0,
      vstolMisc: 1,
    });
  });

  it('computes TestSmallCraft non-primitive pre-2500 DropShip (Gaajian 2485)', () => {
    const result = computeAerospaceSourceChassis(
      baseSource({
        unitType: 'Dropship',
        tonnage: 1500,
        year: 2485,
        motionType: 'Spheroid',
        safeThrust: 4,
        structuralIntegrity: 12,
        armorType: 41,
        fuel: 5000,
        heatsinks: 68,
        designType: 1,
        lifeBoat: 0,
        escapePod: 4,
      }),
    );
    expect(result).toEqual({
      verifier: 'TestSmallCraft',
      family: 'dropShip',
      primitive: false,
      spheroid: true,
      military: true,
      originalBuildYear: 2485,
      structure: 36,
      engine: 429,
      controls: 12,
      fuel: 102,
      freeHeatSinks: 54,
      heatSinks: 14,
      lifeBoats: 28,
    });
  });

  it('computes TestSmallCraft primitive DropShip (Mingo)', () => {
    const result = computeAerospaceSourceChassis(
      baseSource({
        unitType: 'Dropship',
        tonnage: 5000,
        year: 2315,
        motionType: 'Spheroid',
        safeThrust: 3,
        structuralIntegrity: 8,
        armorType: 40,
        fuel: 8571,
        heatsinks: 45,
        designType: 1,
        lifeBoat: 0,
        escapePod: 6,
      }),
    );
    expect(result).toEqual({
      verifier: 'TestSmallCraft',
      family: 'dropShip',
      primitive: true,
      spheroid: true,
      military: true,
      originalBuildYear: 2315,
      structure: 80,
      engine: 1267.5,
      controls: 49,
      fuel: 408,
      freeHeatSinks: 40,
      heatSinks: 5,
      lifeBoats: 42,
    });
  });

  it('computes TestAdvancedAerospace primitive WarShip (Conestoga)', () => {
    const result = computeAerospaceSourceChassis(
      baseSource({
        unitType: 'Warship',
        tonnage: 700000,
        year: 2310,
        safeThrust: 1,
        structuralIntegrity: 20,
        armorType: 40,
        fuel: 12500,
        heatsinks: 250,
        lifeBoat: 40,
        escapePod: 20,
        rawTags: {
          kf_core: '4',
          jump_range: '20',
          sail: '1',
          grav_decks: ['250', '250', '250', '250'],
        },
      }),
    );
    expect(result).toEqual({
      verifier: 'TestAdvancedAerospace',
      family: 'warShip',
      primitive: true,
      driveCoreType: 4,
      jumpRange: 20,
      hasSail: true,
      hasLF: false,
      originalBuildYear: 2310,
      structure: 14000,
      engine: 42000,
      kfDrive: 455000,
      lfBattery: 0,
      sail: 65,
      controls: 1750,
      fuel: 5100,
      freeHeatSinks: 249,
      heatSinks: 1,
      gravDecks: 400,
      lifeBoats: 420,
    });
  });

  it('computes TestAdvancedAerospace SpaceStation with armor_type=40 as non-primitive (Pressurized Yard Small)', () => {
    const result = computeAerospaceSourceChassis(
      baseSource({
        unitType: 'SpaceStation',
        tonnage: 50000,
        year: 2200,
        safeThrust: 0,
        structuralIntegrity: 1,
        armorType: 40,
        fuel: 1000,
        heatsinks: 79,
        lifeBoat: 20,
        escapePod: 45,
        rawTags: {
          sail: '0',
          grav_decks: '100',
          'lithium-fusion': '1', // SpaceStation loader ignores lithium-fusion
        },
      }),
    );
    expect(result).toEqual({
      verifier: 'TestAdvancedAerospace',
      family: 'spaceStation',
      primitive: false,
      driveCoreType: 3,
      jumpRange: 30,
      hasSail: false,
      hasLF: false,
      originalBuildYear: 2200,
      structure: 500,
      engine: 600,
      kfDrive: 0,
      lfBattery: 0,
      sail: 0,
      controls: 50,
      fuel: 102,
      freeHeatSinks: 79,
      heatSinks: 0,
      gravDecks: 100,
      lifeBoats: 455,
    });
  });

  it('computes TestAdvancedAerospace JumpShip with lithium-fusion and default sail', () => {
    const result = computeAerospaceSourceChassis(
      baseSource({
        unitType: 'Jumpship',
        tonnage: 150000,
        year: 2948,
        safeThrust: 0,
        structuralIntegrity: 1,
        fuel: 1500,
        heatsinks: 100,
        lifeBoat: 2,
        escapePod: 4,
        rawTags: {
          'lithium-fusion': '1',
        },
      }),
    );
    expect(result).toEqual({
      verifier: 'TestAdvancedAerospace',
      family: 'jumpShip',
      primitive: false,
      driveCoreType: 0,
      jumpRange: 30,
      hasSail: true,
      hasLF: true,
      originalBuildYear: 2948,
      structure: 1000,
      engine: 1800,
      kfDrive: 142500,
      lfBattery: 1500,
      sail: 50,
      controls: 375,
      fuel: 306,
      freeHeatSinks: 105,
      heatSinks: 0,
      gravDecks: 0,
      lifeBoats: 42,
    });
  });

  it('returns undefined for FixedWingSupport', () => {
    expect(
      computeAerospaceSourceChassis(
        baseSource({ unitType: 'FixedWingSupport', tonnage: 50 }),
      ),
    ).toBeUndefined();
  });
});
