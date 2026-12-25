import { AWARD_CATALOG, getAwardById } from '@/types/award';

import {
  ShieldIcon,
  StarIcon,
  SwordsIcon,
  TrophyIcon,
} from '../awardIconComponents';
import { getAwardIcon } from '../awardIcons';

/** The icon of the catalog award with this id. */
const iconOf = (id: string) => getAwardIcon(getAwardById(id)!);

it('gives every award in the catalog an icon', () => {
  expect(AWARD_CATALOG.filter((award) => !getAwardIcon(award))).toEqual([]);
});

it('shows a star for Lucky Star', () => {
  expect(iconOf('lucky-star')).toBe(StarIcon);
});

it('shows the icon of the category for an award without its own', () => {
  expect(iconOf('flawless-campaign')).toBe(TrophyIcon);
  expect(iconOf('immortal')).toBe(ShieldIcon);
  expect(iconOf('destroyer')).toBe(SwordsIcon);
});
