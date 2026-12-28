/**
 * Artillery values come from the catalog, as MegaMek 48fcb2f64 has them: the
 * Arrow IV launchers (ISArrowIV.java:56-59, CLArrowIV.java:60-63) and the
 * cannons' extreme ranges (SniperCannon.java:75, ThumperCannon.java:75).
 */
import { getAllWeapons } from '@/utils/equipment/equipmentAggregation';

import ballisticOther from '../../../../../../public/data/equipment/official/weapons/ballistic-other.json';

// `getAllWeapons` answers before the catalog is loaded.
it.each([
  ['arrow-iv', 8, 15],
  ['clan-arrow-iv', 9, 12],
])('gives %s the catalog launcher values', (id, long, weight) => {
  expect(getAllWeapons().find((weapon) => weapon.id === id)).toMatchObject({
    ranges: { long },
    weight,
    battleValue: 240,
  });
});

it.each([
  ['sniper-cannon', 16],
  ['thumper-cannon', 21],
])('records the extreme range of %s', (id, extreme) => {
  expect(
    ballisticOther.items.find((item) => item.id === id)?.ranges,
  ).toMatchObject({ extreme });
});
