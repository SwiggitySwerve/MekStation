/** The picture of a generated map has the hexes the battle has. */
import { generateBattlefield } from '@/utils/gameplay/battlefield/generate';
import { TRIAL_SITES } from '@/utils/gameplay/battlefield/trialSites';

import { mapPictureOf } from '../mapPictureOf';

it.each([
  [{ radius: 8 }, 217],
  [{ radius: 19, halfWidth: 11 }, 877],
] as const)('draws every hex of %j', (size, count) => {
  const site = TRIAL_SITES.valley!.river!;
  const result = generateBattlefield({ site, seed: 3, ...size });
  if (!result.ok) throw new Error('no map');
  expect(mapPictureOf(result.battlefield).hexes).toHaveLength(count);
});
