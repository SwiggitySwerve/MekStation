import { parseUnitFields } from '../detail.parse';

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
