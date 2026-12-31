/**
 * What the generator can make. It imports no shape, so the climate table and the
 * recipe can ask without loading the ground: a step that adds a landform, a
 * water or a settlement adds its line here.
 */
import type {
  Landform,
  Settlement,
  SiteWater,
} from '@/types/battlefield/SiteProfile';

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
/** For each settlement that can be built, the landforms it can stand on. */
const SETTLED: Partial<Record<Settlement, readonly Landform[]>> = {
  town: ['plain', 'hills', 'valley'],
};

/**
 * Whether a map can be made of a landform, and of it with a water and a
 * settlement where they are named.
 */
export const canMake = (
  landform: Landform,
  water?: SiteWater,
  settlement: Settlement = 'none',
): boolean =>
  (settlement === 'none' ||
    (SETTLED[settlement]?.includes(landform) ?? false)) &&
  (water === undefined
    ? PAIRS[landform] !== undefined
    : (PAIRS[landform]?.includes(water) ?? false));
