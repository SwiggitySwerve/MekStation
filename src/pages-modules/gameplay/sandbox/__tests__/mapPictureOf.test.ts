/**
 * The picture of a generated map has the hexes the battle has, on the ground
 * of its site.
 */
import {
  GROUND_COLORS,
  type IMapPicture,
} from '@/components/gameplay/battlefieldPicture.model';
import {
  GENERATOR_VERSION,
  battlefieldOf,
  generateBattlefield,
} from '@/utils/gameplay/battlefield/generate';
import { TRIAL_SITES } from '@/utils/gameplay/battlefield/trialSites';

import { mapPictureOf } from '../mapPictureOf';

it.each([
  [{ radius: 8 }, 217],
  [{ radius: 19, halfWidth: 11 }, 877],
  [{ radius: 10, halfWidth: 20 }, 851],
] as const)('draws every hex of %j', (size, count) => {
  const site = TRIAL_SITES.valley!.river!;
  const result = generateBattlefield({ site, seed: 3, ...size });
  if (!result.ok) throw new Error('no map');
  expect(mapPictureOf(result.battlefield).hexes).toHaveLength(count);
});

const flatOf = (picture: IMapPicture) =>
  picture.levels.find(({ level }) => level === 0)?.fill;

it.each([
  [TRIAL_SITES.crater_field!.none!, 'rock'],
  [TRIAL_SITES.valley!.river!, 'grass'],
] as const)('draws the ground of the site, %#', (site, ground) => {
  const made = battlefieldOf(
    { generatorVersion: GENERATOR_VERSION, seed: 3, radius: 5, site },
    undefined,
  );
  if (!made.ok) throw new Error('no map');
  expect(flatOf(mapPictureOf(made.battlefield))).toBe(
    GROUND_COLORS[ground].flat,
  );
});
