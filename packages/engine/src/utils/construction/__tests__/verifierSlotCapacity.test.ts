import { getBlkVerifierCriticalSlots } from '../verifierSlotCapacity';

// MegaMek 48fcb2f64. TestEntity.java:2080–2086 sums Entity.java:6425–6431.
describe('verifier slot capacity from BLK sources', () => {
  it.each([
    ['Aero', 600],
    ['AeroSpaceFighter', 600],
    ['ConvFighter', 600],
    ['FixedWingSupport', 600],
    ['SmallCraft', 500],
    ['Dropship', 500],
    ['Jumpship', 700],
    ['SpaceStation', 700],
    // Two of nine locations have no entry in Aero's inherited slot table.
    ['Warship', 700],
    ['Infantry', 40],
  ] as const)('%s has %i slots', (unitType, expected) => {
    expect(getBlkVerifierCriticalSlots({ unitType })).toBe(expected);
  });

  it.each([
    [0, 20],
    [1, 22],
    [2, 24],
    [3, 26],
    [4, 28],
    [5, 30],
    [6, 32],
    [7, 32],
    [10, 32],
    [-1, undefined],
    [4.5, undefined],
    [NaN, undefined],
    [undefined, undefined],
  ] as const)(
    'counts the squad and its %s troopers',
    (trooperCount, expected) => {
      expect(
        getBlkVerifierCriticalSlots({ unitType: 'BattleArmor', trooperCount }),
      ).toBe(expected);
    },
  );

  it('reads the actual trooper tag before any inferred count', () => {
    const squad = { unitType: 'BattleArmor', trooperCount: 4 };
    expect(
      getBlkVerifierCriticalSlots({
        ...squad,
        rawTags: { 'trooper count': '5' },
      }),
    ).toBe(30);
    expect(
      getBlkVerifierCriticalSlots({
        ...squad,
        rawTags: { 'Trooper COUNT': '4x' },
      }),
    ).toBeUndefined();
  });

  it.each([
    ['Tank', 'Tracked', 50, 4, 125],
    ['Tank', 'Tracked', 50, 5, 150],
    ['Tank', 'Tracked', 50, 6, 175],
    ['Surface', 'Naval', 100, 5, 150],
    ['Hydrofoil', 'Hydrofoil', 400, 5, 150],
    ['Tank', 'Hover', 50, 6, 175],
    ['Tank', 'Tracked', 100, 4, 125],
    ['Tank', 'Wheeled', 80, 4, 125],
    ['Tank', 'WiGE', 80, 4, 125],
    ['Tank', 'Submarine', 300, 4, 125],
    ['Tank', 'Tracked', 101, 6, 175],
    ['Tank', 'Wheeled', 81, 7, 200],
    ['Tank', 'Hover', 51, 8, 225],
    ['Tank', 'WiGE', 81, 6, 175],
    ['Tank', 'Glider', 81, 7, 200],
    ['Naval', 'Naval', 301, 8, 225],
    ['Tank', 'Submarine', 301, 6, 175],
    ['SupportTank', 'Wheeled', 10, 4, 125],
    ['SupportTank', 'Wheeled', 10, 5, 150],
    ['SupportTank', 'Wheeled', 10, 6, 175],
    ['LargeSupportTank', 'Tracked', 150, 6, 175],
    ['LargeSupportTank', 'Tracked', 150, 7, 200],
    ['LargeSupportTank', 'Tracked', 150, 8, 225],
    ['VTOL', 'VTOL', 20, 5, 150],
    ['VTOL', 'VTOL', 20, 6, 175],
    ['SupportVTOL', 'VTOL', 15, 5, 150],
    ['SupportVTOL', 'VTOL', 15, 6, 175],
    ['Tank', 'Tracked', 50, 3, undefined],
    ['Tank', 'Tracked', 50, 7, undefined],
    ['Tank', 'Hover', 51, 5, undefined],
    ['Tank', 'Hover', 51, 9, undefined],
    ['VTOL', 'VTOL', 20, 4, undefined],
    ['VTOL', 'VTOL', 20, 7, undefined],
    ['Tank', 'Invalid', 50, 4, undefined],
    ['Tank', undefined, 50, 4, undefined],
    ['Tank', 'Tracked', NaN, 4, undefined],
  ] as const)(
    '%s %s %s tons with %i armor entries',
    (unitType, motionType, tonnage, length, expected) => {
      const armor: number[] = Array(length).fill(10);
      expect(
        getBlkVerifierCriticalSlots({ unitType, motionType, tonnage, armor }),
      ).toBe(expected);
    },
  );

  it.each([
    'Mek',
    'Mech',
    'BattleMech',
    'IndustrialMech',
    'ProtoMek',
    'ProtoMech',
    'GunEmplacement',
    'HandheldWeapon',
    'BuildingEntity',
    'UnknownType',
  ])('does not infer %s from a vehicle-like armor array', (unitType) => {
    expect(
      getBlkVerifierCriticalSlots({ unitType, armor: [1, 2, 3, 4] }),
    ).toBeUndefined();
  });
});
