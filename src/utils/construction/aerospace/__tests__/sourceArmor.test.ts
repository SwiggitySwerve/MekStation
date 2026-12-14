/**
 * Pinned aerospace/capital source armor tests.
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587; mm-data 50f7efef0c9f775b0258f8283525ed4f906e1985.
 */
import {
  resolveAerospaceSourceArmor,
  type AerospaceArmorSource,
} from '../sourceArmor';
import { measureAerospaceSourceWeight } from '../sourceWeight';

const makeSource = (
  overrides: Partial<AerospaceArmorSource> = {},
): AerospaceArmorSource => ({
  unitType: 'AeroSpaceFighter',
  tonnage: 50,
  type: 'IS Level 2',
  armor: [20, 15, 15, 10],
  rawTags: {},
  ...overrides,
});

describe('resolveAerospaceSourceArmor — TestAero (MegaMek 48fcb2f64)', () => {
  // Entity.java:13145-13163; ArmorType.java:378-1163; mm-data 50f7efe.
  it.each([
    {
      name: 'ASF Reflective (Kublai E, code 3)',
      source: makeSource({
        tonnage: 80,
        type: 'Mixed (Clan Chassis) Advanced',
        armorType: 3,
        armor: [51, 46, 46, 41],
        rawTags: { armor_tech_level: '2' },
      }),
      weight: 11.5,
      pointsPerTon: 16,
      maxPoints: 640,
      availablePoints: 184,
    },
    {
      name: 'ASF Ferro-Lamellor (Lucifer III C, code 16)',
      source: makeSource({
        tonnage: 65,
        type: 'Mixed (IS Chassis) Advanced',
        armorType: 16,
        armor: [121, 86, 86, 85],
        rawTags: { armor_tech_level: '6' },
      }),
      weight: 27,
      pointsPerTon: 14,
      maxPoints: 520,
      availablePoints: 378,
    },
    {
      name: 'ASF Heavy Ferro-Alum (Aeshna Heavy Drone, code 20)',
      source: makeSource({
        tonnage: 100,
        type: 'IS Level 4',
        armorType: 20,
        armor: [85, 64, 64, 54],
        rawTags: { armor_tech_level: '7' },
      }),
      weight: 13.5,
      pointsPerTon: 19.84,
      maxPoints: 800,
      availablePoints: 267,
    },
    {
      name: 'ASF Ferro-Alum Proto (Starfire SF-1X, code 27)',
      source: makeSource({
        tonnage: 55,
        type: 'IS Level 4',
        armorType: 27,
        armor: [42, 31, 31, 21],
        rawTags: { armor_tech_level: '7' },
      }),
      weight: 7,
      pointsPerTon: 17.92,
      maxPoints: 440,
      availablePoints: 125,
    },
    {
      name: 'ASF Primitive Fighter (Firebird FR-1, code 39, atl=-1)',
      source: makeSource({
        tonnage: 45,
        type: 'IS Level 4',
        armorType: 39,
        armor: [12, 9, 9, 7],
        rawTags: { armor_tech_level: '-1' },
      }),
      weight: 3.5,
      pointsPerTon: 16 * 0.67,
      maxPoints: 360,
      availablePoints: 37,
    },
    {
      name: 'ConvFighter Vehicular Stealth (Saroyan Jump Bomber, code 22)',
      source: makeSource({
        unitType: 'ConvFighter',
        tonnage: 25,
        type: 'IS Level 3',
        armorType: 22,
        armor: [8, 6, 6, 4],
        rawTags: { armor_tech_level: '5' },
      }),
      weight: 1.5,
      pointsPerTon: 16,
      maxPoints: 25,
      availablePoints: 24,
    },
    {
      name: 'ASF Clan Ferro-Alum vs IS Ferro-Alum (code 19)',
      source: makeSource({
        tonnage: 50,
        type: 'Clan Level 2',
        armorType: 19,
        armor: [48, 48, 48, 48],
        rawTags: { armor_tech_level: '2' },
      }),
      weight: 10,
      pointsPerTon: 19.2,
      maxPoints: 400,
      availablePoints: 192,
    },
    {
      name: 'ASF Light Ferro-Alum (code 21)',
      source: makeSource({
        tonnage: 50,
        armorType: 21,
        armor: [30, 20, 20, 15],
      }),
      weight: 5.5,
      pointsPerTon: 16.96,
      maxPoints: 400,
      availablePoints: 93,
    },
    {
      name: 'ASF Hardened / Reactive / APA / Ballistic-Reinforced',
      source: makeSource({
        tonnage: 50,
        armorType: 4,
        armor: [16, 16, 16, 16],
      }),
      weight: 8,
      pointsPerTon: 8,
      maxPoints: 400,
      availablePoints: 64,
    },
  ])(
    'matches pinned Java getWeightArmor for $name',
    ({ source, weight, pointsPerTon, maxPoints, availablePoints }) => {
      const res = resolveAerospaceSourceArmor(source);
      expect(res).toEqual({
        supported: true,
        verifier: 'TestAero',
        termKey: 'getWeightArmor',
        weight,
        allocatedWeight: weight,
        allocatedPoints: source.armor.reduce((a, b) => a + b, 0),
        isPatchwork: false,
        isPrimitiveLargeCraft: false,
        pointsPerTon,
        limits: {
          maximumTonnage: null,
          maximumPoints: maxPoints,
          availablePoints,
        },
      });
    },
  );

  // ConstructionReference.java:103; TestEntity.java:600-615; BLKAeroSpaceFighterFile.java:148-165.
  it('computes getWeightAllocatedArmor for patchwork ASF (Nanook)', () => {
    const res = resolveAerospaceSourceArmor(
      makeSource({
        tonnage: 25,
        type: 'Mixed (IS Chassis) Experimental',
        armorType: 7,
        armor: [32, 20, 20, 14],
        rawTags: {
          Nose_armor_type: '0',
          Nose_armor_tech: 'Inner Sphere',
          'Left Wing_armor_type': '3',
          'Left Wing_armor_tech': '(Unknown Technology Base)',
          'Right Wing_armor_type': '3',
          'Right Wing_armor_tech': '(Unknown Technology Base)',
          Aft_armor_type: '2',
          Aft_armor_tech: 'Clan',
        },
      }),
    );
    expect(res).toEqual({
      supported: true,
      verifier: 'TestAero',
      termKey: 'getWeightAllocatedArmor',
      weight: 5.5,
      allocatedWeight: 5.5,
      allocatedPoints: 86,
      isPatchwork: true,
      isPrimitiveLargeCraft: false,
      pointsPerTon: null,
      limits: {
        maximumTonnage: null,
        maximumPoints: 200,
        availablePoints: null,
      },
    });
  });

  // blk-aerospace-armor.json order: [NOSE, RIGHT_WING, LEFT_WING, AFT] (BLKAeroSpaceFighterFile:63-66).
  it('maps patchwork armor array order [Nose, RW, LW, Aft] and per-arc tech side', () => {
    const res = resolveAerospaceSourceArmor(
      makeSource({
        tonnage: 50,
        type: 'Mixed (IS Chassis) Experimental',
        armorType: 7,
        armor: [16, 40, 19, 12],
        rawTags: {
          Nose_armor_type: '0', // 16 / 16 = 1.0
          Nose_armor_tech: 'Inner Sphere',
          'Right Wing_armor_type': '4', // Hardened: 40 / 8 = 5.0
          'Right Wing_armor_tech': 'Inner Sphere',
          'Left Wing_armor_type': '19', // Clan Ferro-Alum: 19 / 19.2 = 0.98958...
          'Left Wing_armor_tech': 'Clan',
          Aft_armor_type: '23', // APA: 12 / 12 = 1.0
          Aft_armor_tech: 'Inner Sphere',
        },
      }),
    );
    expect(res).toMatchObject({
      supported: true,
      termKey: 'getWeightAllocatedArmor',
      weight: 8, // 1 + 5 + 0.98958 + 1 = 7.98958 -> 8.0
      allocatedPoints: 87,
      isPatchwork: true,
    });
  });
});

describe('resolveAerospaceSourceArmor — TestSmallCraft (MegaMek 48fcb2f64)', () => {
  // SmallCraft.java:153-155,783-796; TestSmallCraft.java:107-139.
  it.each([
    {
      name: 'Primitive Dropship (Mingo, code 40)',
      source: makeSource({
        unitType: 'Dropship',
        tonnage: 5000,
        structuralIntegrity: 8,
        motionType: 'Spheroid',
        type: 'IS Level 2',
        armorType: 40,
        armor: [92, 80, 80, 65],
        rawTags: { armor_tech_level: '1' },
      }),
      weight: 28.5,
      isPrimitiveLargeCraft: true,
      pointsPerTon: 16,
      maxTonnage: 28.5,
      maxPoints: 322,
      availablePoints: 322,
    },
    {
      name: 'Mixed-Clan Dropship with IS armor_tech_level=1 (Confederate C 3048)',
      source: makeSource({
        unitType: 'Dropship',
        tonnage: 1900,
        structuralIntegrity: 10,
        motionType: 'Spheroid',
        type: 'Mixed (Clan Chassis) Advanced',
        armorType: 41,
        armor: [180, 160, 160, 116],
        rawTags: { armor_tech_level: '1' },
      }),
      weight: 36,
      isPrimitiveLargeCraft: false,
      pointsPerTon: 16,
      maxTonnage: 36,
      maxPoints: 616,
      availablePoints: 616,
    },
    {
      name: 'Heavy Ferro-Alum Dropship (Cockatrice Monitor Platform, code 20)',
      source: makeSource({
        unitType: 'Dropship',
        tonnage: 800,
        structuralIntegrity: 15,
        motionType: 'Spheroid',
        type: 'IS Level 4',
        armorType: 20,
        armor: [221, 221, 221, 210],
        rawTags: { armor_tech_level: '7' },
      }),
      weight: 41,
      isPrimitiveLargeCraft: false,
      pointsPerTon: 19.84,
      maxTonnage: 54,
      maxPoints: 1131,
      availablePoints: 873,
    },
    {
      name: 'Zero-tonnage SI-bonus SmallCraft (Escape Pod, code 41)',
      source: makeSource({
        unitType: 'SmallCraft',
        tonnage: 5,
        structuralIntegrity: 1,
        motionType: 'Aerodyne',
        type: 'IS Level 2',
        armorType: 41,
        armor: [1, 1, 1, 1],
        rawTags: { armor_tech_level: '-1' },
      }),
      weight: 0,
      isPrimitiveLargeCraft: false,
      pointsPerTon: 16,
      maxTonnage: 4.5,
      maxPoints: 76,
      availablePoints: 4,
    },
    {
      name: 'Legacy standard code 0 normalized to 41 on Clan Dropship',
      source: makeSource({
        unitType: 'Dropship',
        tonnage: 18000,
        structuralIntegrity: 25,
        motionType: 'Spheroid',
        type: 'Clan Level 3',
        armorType: 0,
        armor: [400, 400, 400, 400],
      }),
      weight: 88.5, // (1600 - 100) / 17 = 88.235 -> 88.5
      isPrimitiveLargeCraft: false,
      pointsPerTon: 17,
      maxTonnage: 90,
      maxPoints: 1630,
      availablePoints: 1604,
    },
  ])(
    'matches pinned Java weight and limits for $name',
    ({
      source,
      weight,
      isPrimitiveLargeCraft,
      pointsPerTon,
      maxTonnage,
      maxPoints,
      availablePoints,
    }) => {
      const res = resolveAerospaceSourceArmor(source);
      expect(res).toEqual({
        supported: true,
        verifier: 'TestSmallCraft',
        termKey: 'getWeightArmor',
        weight,
        allocatedWeight: weight,
        allocatedPoints: source.armor.reduce((a, b) => a + b, 0),
        isPatchwork: false,
        isPrimitiveLargeCraft,
        pointsPerTon,
        limits: {
          maximumTonnage: maxTonnage,
          maximumPoints: maxPoints,
          availablePoints,
        },
      });
    },
  );

  // BLKSmallCraftFile.java:200-203; BLKDropshipFile.java:220-223.
  it('honors explicit armorWeight tag override when present on large craft', () => {
    const res = resolveAerospaceSourceArmor(
      makeSource({
        unitType: 'SmallCraft',
        tonnage: 200,
        structuralIntegrity: 8,
        motionType: 'Aerodyne',
        type: 'IS Level 2',
        armorType: 41,
        armor: [100, 100, 100, 100],
        rawTags: { armorWeight: '25.5' },
      }),
    );
    expect(res).toMatchObject({
      supported: true,
      weight: 25.5,
      limits: { availablePoints: 440, maximumTonnage: 36, maximumPoints: 608 },
    });
  });
});

describe('resolveAerospaceSourceArmor — TestAdvancedAerospace (MegaMek 48fcb2f64)', () => {
  // Jumpship.java:1062-1079,1232-1234; TestAdvancedAerospace.java:102-152; RoundWeight.java:56,119-121.
  it.each([
    {
      name: 'Clan Imp Ferro-Alum JumpShip (Comitatus 2995, truncation boundary 120.0)',
      source: makeSource({
        unitType: 'Jumpship',
        tonnage: 250000,
        structuralIntegrity: 1,
        type: 'Clan Level 2',
        armorType: 13,
        armor: [15, 14, 14, 13, 14, 14],
        rawTags: { armor_tech_level: '2' },
      }),
      weight: 120,
      isPrimitiveLargeCraft: false,
      pointsPerTon: 0.7,
      maxTonnage: 138.5, // floor(1 * 250000 / 1800 * 2) / 2
      maxPoints: 96,
      availablePoints: 84,
    },
    {
      name: 'Clan Imp Ferro-Alum SpaceStation (Olympus 2942, truncation boundary 120.0)',
      source: makeSource({
        unitType: 'SpaceStation',
        tonnage: 1000000,
        structuralIntegrity: 1,
        type: 'Clan Level 3',
        armorType: 13,
        armor: [14, 14, 14, 14, 14, 14],
        rawTags: { armor_tech_level: '6' },
      }),
      weight: 120,
      isPrimitiveLargeCraft: false,
      pointsPerTon: 0.7,
      maxTonnage: 3393, // floor((1 * 1000000 / 300 + 60) * 2) / 2
      maxPoints: 2375,
      availablePoints: 84,
    },
    {
      name: 'SpaceStation with armor_type=40 is NOT primitive (Pressurized Yard - Small 2200)',
      source: makeSource({
        unitType: 'SpaceStation',
        tonnage: 50000,
        structuralIntegrity: 1,
        type: 'IS Level 3',
        armorType: 40,
        armor: [5, 5, 5, 5, 5, 5],
        rawTags: { armor_tech_level: '1' },
      }),
      weight: 37.5, // 30 / 0.8 = 37.5 (NO 0.66 divisor!)
      isPrimitiveLargeCraft: false,
      pointsPerTon: 0.8,
      maxTonnage: 226.5,
      maxPoints: 181,
      availablePoints: 30,
    },
    {
      name: 'Primitive WarShip with kf_core=4 uses 0.66 divisor (Conestoga)',
      source: makeSource({
        unitType: 'Warship',
        tonnage: 700000,
        structuralIntegrity: 20,
        type: 'IS Level 3',
        armorType: 40,
        armor: [15, 13, 13, 7, 11, 11],
        rawTags: { armor_tech_level: '5', kf_core: '4' },
      }),
      weight: 237.5, // ceil(70 / 0.66) = 107; 107 - 12 = 95; 95 / 0.4 = 237.5
      isPrimitiveLargeCraft: true,
      pointsPerTon: 0.4,
      maxTonnage: 280, // floor(20 * 700000 / 50000 * 2) / 2
      maxPoints: 81, // trunc(floor(280 * 0.4 + 12) * 0.66) = trunc(124 * 0.66) = 81
      availablePoints: 70, // trunc(floor(237.5 * 0.4 + 12) * 0.66) = trunc(107 * 0.66) = 70
    },
    {
      name: 'Clan Ferro-Carbide WarShip (Aegis Heavy Cruiser 2843, code 11)',
      source: makeSource({
        unitType: 'Warship',
        tonnage: 750000,
        structuralIntegrity: 75,
        type: 'Clan Level 3',
        armorType: 11,
        armor: [91, 101, 101, 91, 101, 101],
        rawTags: { armor_tech_level: '6', kf_core: '1' },
      }),
      weight: 598,
      isPrimitiveLargeCraft: false,
      pointsPerTon: 0.9,
      maxTonnage: 1125,
      maxPoints: 1060,
      availablePoints: 586,
    },
    {
      name: 'Clan Lamellor Ferro-Carbide WarShip (Black Lion II 2843, code 12)',
      source: makeSource({
        unitType: 'Warship',
        tonnage: 810000,
        structuralIntegrity: 75,
        type: 'Clan Level 3',
        armorType: 12,
        armor: [151, 168, 168, 151, 168, 168],
        rawTags: { armor_tech_level: '6', kf_core: '1' },
      }),
      weight: 842,
      isPrimitiveLargeCraft: false,
      pointsPerTon: 1.1,
      maxTonnage: 1215,
      maxPoints: 1384,
      availablePoints: 974,
    },
  ])(
    'matches pinned Java weight and limits for $name',
    ({
      source,
      weight,
      isPrimitiveLargeCraft,
      pointsPerTon,
      maxTonnage,
      maxPoints,
      availablePoints,
    }) => {
      const res = resolveAerospaceSourceArmor(source);
      expect(res).toEqual({
        supported: true,
        verifier: 'TestAdvancedAerospace',
        termKey: 'getWeightArmor',
        weight,
        allocatedWeight: weight,
        allocatedPoints: source.armor.reduce((a, b) => a + b, 0),
        isPatchwork: false,
        isPrimitiveLargeCraft,
        pointsPerTon,
        limits: {
          maximumTonnage: maxTonnage,
          maximumPoints: maxPoints,
          availablePoints,
        },
      });
    },
  );
});

describe('resolveAerospaceSourceArmor — explicit unsupported reasons', () => {
  it.each([
    {
      label: 'FixedWingSupport belongs to TestSupportVehicle BAR owner',
      source: makeSource({ unitType: 'FixedWingSupport', armorType: 47 }),
      pattern: /FixedWingSupport|TestSupportVehicle/i,
    },
    {
      label: 'unknown unit type',
      source: makeSource({ unitType: 'Tank' }),
      pattern: /Unsupported unitType/i,
    },
    {
      label: 'unsupported fighter armor code (mech Ferro-Fibrous 1)',
      source: makeSource({ armorType: 1 }),
      pattern: /Unsupported TestAero armor_type 1/i,
    },
    {
      label: 'unsupported SmallCraft armor code (Ferro-Lamellor 16)',
      source: makeSource({
        unitType: 'Dropship',
        tonnage: 1000,
        structuralIntegrity: 10,
        armorType: 16,
      }),
      pattern: /Unsupported TestSmallCraft armor_type 16/i,
    },
    {
      label: 'unsupported capital armor code (Ferro-Alum 19)',
      source: makeSource({
        unitType: 'Warship',
        tonnage: 500000,
        structuralIntegrity: 50,
        armor: [10, 10, 10, 10, 10, 10],
        armorType: 19,
      }),
      pattern: /Unsupported TestAdvancedAerospace armor_type 19/i,
    },
    {
      label: 'patchwork on ConvFighter',
      source: makeSource({ unitType: 'ConvFighter', armorType: 7 }),
      pattern: /Patchwork.*AeroSpaceFighter/i,
    },
    {
      label: 'patchwork on Dropship',
      source: makeSource({
        unitType: 'Dropship',
        tonnage: 1000,
        structuralIntegrity: 10,
        armorType: 7,
      }),
      pattern: /Patchwork.*AeroSpaceFighter/i,
    },
    {
      label: 'missing patchwork arc tag',
      source: makeSource({
        armorType: 7,
        rawTags: { Nose_armor_type: '0' },
      }),
      pattern: /Missing or invalid patchwork armor type.*Right Wing/i,
    },
    {
      label: 'nested patchwork code 7 in arc',
      source: makeSource({
        armorType: 7,
        rawTags: {
          Nose_armor_type: '7',
          'Right Wing_armor_type': '0',
          'Left Wing_armor_type': '0',
          Aft_armor_type: '0',
        },
      }),
      pattern: /Unsupported patchwork armor_type 7/i,
    },
    {
      label: 'wrong armor array length for fighter (3 instead of 4)',
      source: makeSource({ armor: [10, 10, 10] }),
      pattern: /Expected 4 armor locations/i,
    },
    {
      label: 'wrong armor array length for capital (4 instead of 6)',
      source: makeSource({
        unitType: 'Warship',
        tonnage: 500000,
        structuralIntegrity: 50,
        armor: [10, 10, 10, 10],
        armorType: 41,
      }),
      pattern: /Expected 6 armor locations/i,
    },
    {
      label: 'missing structuralIntegrity on SmallCraft',
      source: makeSource({
        unitType: 'SmallCraft',
        tonnage: 200,
        armorType: 41,
      }),
      pattern: /structural_integrity/i,
    },
    {
      label: 'non-positive tonnage',
      source: makeSource({ tonnage: 0 }),
      pattern: /tonnage/i,
    },
    {
      label: 'negative armor allocation',
      source: makeSource({ armor: [10, -1, 10, 10] }),
      pattern: /armor allocation/i,
    },
    {
      label: 'non-numeric armor_tech_level',
      source: makeSource({ rawTags: { armor_tech_level: 'bogus' } }),
      pattern: /armor_tech_level/i,
    },
    {
      label: 'non-numeric kf_core on Warship',
      source: makeSource({
        unitType: 'Warship',
        tonnage: 500000,
        structuralIntegrity: 50,
        armor: [10, 10, 10, 10, 10, 10],
        armorType: 41,
        rawTags: { kf_core: 'bad' },
      }),
      pattern: /kf_core/i,
    },
  ])(
    'returns explicit unsupported reason for $label',
    ({ source, pattern }) => {
      const res = resolveAerospaceSourceArmor(source);
      expect(res.supported).toBe(false);
      if (!res.supported) {
        expect(res.reason).toMatch(pattern);
      }
    },
  );
});

describe('resolveAerospaceSourceArmor — strict <armorWeight> parsing & cross-family semantics (MegaMek 48fcb2f64)', () => {
  const familySources: readonly {
    readonly label: string;
    readonly source: AerospaceArmorSource;
    readonly expectedVerifier:
      | 'TestAero'
      | 'TestSmallCraft'
      | 'TestAdvancedAerospace';
    readonly expectedAllocatedWeight: number;
  }[] = [
    {
      label: 'SmallCraft (BLKSmallCraftFile.java:200-204)',
      source: makeSource({
        unitType: 'SmallCraft',
        tonnage: 200,
        structuralIntegrity: 8,
        motionType: 'Aerodyne',
        type: 'IS Level 2',
        armorType: 41,
        armor: [100, 100, 100, 100],
      }),
      expectedVerifier: 'TestSmallCraft',
      expectedAllocatedWeight: 23, // (400 - 32) / 16 = 23.0
    },
    {
      label: 'Dropship (BLKDropshipFile.java:220-224)',
      source: makeSource({
        unitType: 'Dropship',
        tonnage: 1900,
        structuralIntegrity: 10,
        motionType: 'Spheroid',
        type: 'IS Level 2',
        armorType: 41,
        armor: [180, 160, 160, 116],
      }),
      expectedVerifier: 'TestSmallCraft',
      expectedAllocatedWeight: 36, // (616 - 40) / 16 = 36.0
    },
    {
      label: 'Jumpship (BLKJumpshipFile.java:260-264)',
      source: makeSource({
        unitType: 'Jumpship',
        tonnage: 250000,
        structuralIntegrity: 1,
        type: 'Clan Level 2',
        armorType: 13,
        armor: [15, 14, 14, 13, 14, 14],
        rawTags: { armor_tech_level: '2' },
      }),
      expectedVerifier: 'TestAdvancedAerospace',
      expectedAllocatedWeight: 120,
    },
    {
      label: 'Warship (BLKWarshipFile.java:294-298)',
      source: makeSource({
        unitType: 'Warship',
        tonnage: 750000,
        structuralIntegrity: 75,
        type: 'Clan Level 3',
        armorType: 11,
        armor: [91, 101, 101, 91, 101, 101],
        rawTags: { armor_tech_level: '6', kf_core: '1' },
      }),
      expectedVerifier: 'TestAdvancedAerospace',
      expectedAllocatedWeight: 598,
    },
    {
      label: 'SpaceStation (BLKSpaceStationFile.java:251-255)',
      source: makeSource({
        unitType: 'SpaceStation',
        tonnage: 50000,
        structuralIntegrity: 1,
        type: 'IS Level 3',
        armorType: 40,
        armor: [5, 5, 5, 5, 5, 5],
        rawTags: { armor_tech_level: '1' },
      }),
      expectedVerifier: 'TestAdvancedAerospace',
      expectedAllocatedWeight: 37.5,
    },
    {
      label:
        'Uniform AeroSpaceFighter (TestAero.java:1108 / editor paid budget)',
      source: makeSource({
        unitType: 'AeroSpaceFighter',
        tonnage: 50,
        type: 'IS Level 2',
        armorType: 0,
        armor: [20, 15, 15, 10],
      }),
      expectedVerifier: 'TestAero',
      expectedAllocatedWeight: 4, // 60 / 16 = 3.75 -> 4.0
    },
    {
      label: 'Uniform ConvFighter (TestAero.java:1108 / editor paid budget)',
      source: makeSource({
        unitType: 'ConvFighter',
        tonnage: 25,
        type: 'IS Level 2',
        armorType: 0,
        armor: [8, 6, 6, 4],
      }),
      expectedVerifier: 'TestAero',
      expectedAllocatedWeight: 1.5, // 24 / 16 = 1.5
    },
  ];

  it.each(familySources)(
    'rejects non-decimal, multi-line, Unicode-whitespace, overflow, empty, and negative <armorWeight> fail-closed on $label',
    ({ source }) => {
      const malformed: readonly (string | string[])[] = [
        '',
        '   ',
        [],
        '0x10',
        '0b10',
        '0o10',
        '1_000',
        '\u00a018.5',
        '18.5 20',
        '18.5\n20',
        ['18.5', '20'],
        '18.5d',
        '1e999',
        '-0.5',
        '-3',
        'NaN',
        'Infinity',
        '-Infinity',
        'abc',
      ];
      for (const bad of malformed) {
        const res = resolveAerospaceSourceArmor({
          ...source,
          rawTags: { ...source.rawTags, armorWeight: bad },
        });
        expect(res.supported).toBe(false);
        if (!res.supported) {
          expect(res.reason).toMatch(/armorWeight/i);
        }
      }
    },
  );

  it.each(familySources)(
    'accepts strict decimal/scientific <armorWeight> (normalizing -0/0.0 to +0, case-insensitive tag) while keeping allocatedWeight independent on $label',
    ({ source, expectedVerifier, expectedAllocatedWeight }) => {
      const validCases: readonly {
        readonly tag: string;
        readonly raw: string | string[];
        readonly expected: number;
      }[] = [
        { tag: 'armorWeight', raw: '0', expected: 0 },
        { tag: 'armorWeight', raw: '0.0', expected: 0 },
        { tag: 'armorWeight', raw: '-0', expected: 0 },
        { tag: 'ARMORWEIGHT', raw: '+18.5', expected: 18.5 },
        { tag: 'ArmorWeight', raw: '  1.5e1  ', expected: 15 },
        { tag: 'armorWeight', raw: '\n.5\n', expected: 0.5 },
        { tag: 'armorWeight', raw: [' 12. ', ''], expected: 12 },
      ];
      for (const { tag, raw, expected } of validCases) {
        const res = resolveAerospaceSourceArmor({
          ...source,
          rawTags: { ...source.rawTags, [tag]: raw },
        });
        expect(res.supported).toBe(true);
        if (res.supported) {
          expect(res.verifier).toBe(expectedVerifier);
          expect(Object.is(res.weight, expected)).toBe(true);
          expect(res.allocatedWeight).toBe(expectedAllocatedWeight);
        }
      }
    },
  );

  it('preserves patchwork ASF getWeightAllocatedArmor ignoring even malformed <armorWeight> (TestAero.java:1105-1107)', () => {
    for (const ignored of ['0x10', '18.5\n20', '-5', '']) {
      const res = resolveAerospaceSourceArmor(
        makeSource({
          tonnage: 50,
          type: 'Mixed (IS Chassis) Experimental',
          armorType: 7,
          armor: [16, 16, 0, 0],
          rawTags: {
            armorWeight: ignored,
            Nose_armor_type: '0',
            'Right Wing_armor_type': '0',
            'Left Wing_armor_type': '0',
            Aft_armor_type: '0',
          },
        }),
      );
      expect(res).toMatchObject({
        supported: true,
        verifier: 'TestAero',
        termKey: 'getWeightAllocatedArmor',
        weight: 2,
        allocatedWeight: 2,
        isPatchwork: true,
      });
    }
  });

  it('preserves FixedWingSupport delegation to TestSupportVehicle regardless of <armorWeight> (BLKFixedWingSupportFile.java:168)', () => {
    const res = resolveAerospaceSourceArmor(
      makeSource({
        unitType: 'FixedWingSupport',
        armorType: 47,
        rawTags: { armorWeight: '0x10' },
      }),
    );
    expect(res.supported).toBe(false);
    if (!res.supported) {
      expect(res.reason).toMatch(/FixedWingSupport|TestSupportVehicle/i);
    }
  });

  it('keeps independent sourceWeight.ts read-only calculation unaffected by <armorWeight>', () => {
    const baseSmallCraft = {
      unitType: 'SmallCraft',
      tonnage: 200,
      safeThrust: 4,
      structuralIntegrity: 8,
      year: 3050,
      type: 'IS Level 2',
      motionType: 'Aerodyne',
      armorType: 41,
      heatsinks: 0,
      fuel: 0,
      armor: [100, 100, 100, 100],
      rawTags: {},
      crew: 6,
      transporters: ['crewquarters:42:0:1'],
    };
    const withoutTag = measureAerospaceSourceWeight(baseSmallCraft);
    const withPaidTag = measureAerospaceSourceWeight({
      ...baseSmallCraft,
      rawTags: { armorWeight: '50' },
    });
    const withMalformedTag = measureAerospaceSourceWeight({
      ...baseSmallCraft,
      rawTags: { armorWeight: '0x10' },
    });
    expect(withoutTag).toBeDefined();
    expect(withPaidTag).toEqual(withoutTag);
    expect(withMalformedTag).toEqual(withoutTag);
  });
});
