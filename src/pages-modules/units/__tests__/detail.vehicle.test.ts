import {
  parseUnitFields,
  savedUnitDetails,
  savedUnitFamily,
} from '../detail.parse';

it('reads the movement and armor of an imported vehicle', () => {
  expect(
    parseUnitFields({
      parsedData: {
        movement: { cruiseMP: 2, flankMP: 3, jumpMP: 0 },
        armor: { type: 'STANDARD', byLocation: { FRONT: 80, REAR: 40 } },
      },
    } as unknown as Parameters<typeof parseUnitFields>[0]),
  ).toMatchObject({
    movement: { cruiseMP: 2, flankMP: 3 },
    armor: { FRONT: 80, REAR: 40 },
    totalArmor: 120,
  });
});

it('reads the older field names of a saved design for the unit cards', () => {
  const saved = {
    unitType: 'BattleMech',
    techBase: 'Inner Sphere',
    parsedData: {
      techBase: 'MIXED',
      movement: { walkMP: 4, jumpMP: 4, jumpJetType: 'STANDARD' },
      armorAllocation: { HEAD: 9 },
      heatSinks: { type: 'DOUBLE', total: 12 },
      equipment: [{ equipmentId: 'srm-6', location: 'LEFT_TORSO' }],
    },
  } as unknown as Parameters<typeof savedUnitDetails>[0];

  expect(savedUnitDetails(saved)).toMatchObject({
    techBase: 'MIXED',
    movement: { walk: 4, jump: 4, jumpJetType: 'STANDARD' },
    armor: { allocation: { HEAD: 9 } },
    heatSinks: { type: 'DOUBLE', count: 12 },
    equipment: [{ id: 'srm-6', location: 'LEFT_TORSO' }],
  });
  expect(savedUnitFamily(saved)).toBe('battlemechs');
  expect(savedUnitFamily({ ...saved, unitType: 'Vehicle' })).toBe('vehicles');
});
