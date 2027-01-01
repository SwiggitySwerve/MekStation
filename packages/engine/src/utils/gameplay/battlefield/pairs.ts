/**
 * What the generator can make. It imports no shape, so the climate table and the
 * recipe can ask without loading the ground: a step that adds a landform or a
 * water adds its line here.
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

/** The landforms a trench line can be laid on, whatever their water. */
const WITH_WORKS: ReadonlySet<Landform> = new Set(['plain', 'hills', 'valley']);

/** Whether field works can be laid on a landform. */
export const canHaveWorks = (landform: Landform): boolean =>
  WITH_WORKS.has(landform);
