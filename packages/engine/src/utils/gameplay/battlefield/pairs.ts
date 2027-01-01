/**
 * What the generator can make. It imports no shape, so the climate table and the
 * recipe can ask without loading the ground: a step that adds a landform or a
 * water adds its line here.
 */
import type {
  ISiteProfile,
  Landform,
  Settlement,
  SiteWater,
} from '@/types/battlefield/SiteProfile';
import type { IBoardSize } from '@/utils/gameplay/boardShape';

import { isOfferedSize } from '@/utils/gameplay/mapRadii';

/** The waters the plain and the hills are made with. */
const OPEN_GROUND: readonly SiteWater[] = [
  'none',
  'dry_bed',
  'lake',
  'river',
  'frozen_lake',
  'frozen_river',
];
/** For each landform that can be made, the waters it can be made with. */
const PAIRS: Partial<Record<Landform, readonly SiteWater[]>> = {
  plain: OPEN_GROUND,
  hills: OPEN_GROUND,
  valley: ['river', 'dry_bed', 'frozen_river'],
};

/**
 * Whether a map can be made of a landform, and of it with a water and a
 * settlement where they are named. No settlement is built yet.
 */
export const canMake = (
  landform: Landform,
  water?: SiteWater,
  settlement: Settlement = 'none',
): boolean =>
  settlement === 'none' &&
  (water === undefined
    ? PAIRS[landform] !== undefined
    : (PAIRS[landform]?.includes(water) ?? false));

/**
 * Why a site cannot be made on a board of this size, or nothing. A hexagon on
 * offer takes every site: `canMake` says what goes together on every board.
 */
export function sizeRefusal(
  size: IBoardSize,
  { landform, settlement }: Pick<ISiteProfile, 'landform' | 'settlement'>,
  convoy = false,
): string | undefined {
  if (!isOfferedSize(size)) return 'No map of this size can be made.';
  const { radius, halfWidth } = size;
  if (halfWidth === undefined) return undefined;
  if (halfWidth > radius) return 'A wide map cannot be made yet.';
  if (settlement !== 'none') return 'A long map cannot have a settlement yet.';
  if (convoy) return 'A long map cannot have a convoy yet.';
  if (landform !== 'valley') return 'A long map can only be a valley so far.';
  return undefined;
}
