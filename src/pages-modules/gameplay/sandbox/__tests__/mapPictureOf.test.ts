import {
  GROUND_COLORS,
  type IMapPicture,
} from '@/components/gameplay/battlefieldPicture.model';
import { TRIAL_SITES } from '@/utils/gameplay/battlefield/__tests__/trialSites';
import { battlefieldOf } from '@/utils/gameplay/battlefield/generate';
import { GENERATOR_VERSION } from '@/utils/gameplay/battlefield/generate';

import { mapPictureOf } from '../mapPictureOf';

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
