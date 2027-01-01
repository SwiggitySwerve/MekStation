/**
 * Terrain Visual Map
 *
 * Resolves a terrain `(type, level)` pair to a visual key identifying the
 * art asset.
 *
 * Design note: the `TerrainType` enum has single `Building` and
 * `Water` entries with a numeric `level` field; we derive density-based
 * visual keys from (type, level) so we don't have to widen the enum.
 * Building level 1 -> light, 2 -> medium, 3 -> heavy, 4+ -> hardened.
 * Water level 0..1 -> shallow, 2+ -> deep.
 */

import { isBunker } from '@/types/gameplay/Bunker';
import {
  type ITerrainFeature,
  TerrainType,
} from '@/types/gameplay/TerrainTypes';

/**
 * All visual keys this project ships art for. Exhaustive list used by
 * spec-compliance tests and the symbol-defs component.
 */
export type TerrainVisualKey =
  | 'clear'
  | 'light-woods'
  | 'heavy-woods'
  | 'light-building'
  | 'medium-building'
  | 'heavy-building'
  | 'hardened-building'
  | 'bunker-building'
  | 'shallow-water'
  | 'deep-water'
  | 'rough'
  | 'rubble'
  | 'pavement';

/**
 * Ordered list of every visual key we render. Exposed for the symbol
 * defs component so it can emit one `<symbol>` per key.
 */
export const TERRAIN_VISUAL_KEYS: readonly TerrainVisualKey[] = [
  'clear',
  'light-woods',
  'heavy-woods',
  'light-building',
  'medium-building',
  'heavy-building',
  'hardened-building',
  'bunker-building',
  'shallow-water',
  'deep-water',
  'rough',
  'rubble',
  'pavement',
] as const;

/**
 * Base (background) fill of each terrain art symbol. The SVG board paints
 * these under the symbol detail; the 3D battle view uses them as ground
 * colours so both boards read the same. The palette is muted and natural
 * (olive ground, slate water, warm stone) so bright unit tokens stay the
 * most saturated marks on the board.
 */
export const TERRAIN_ART_BASE_FILLS: Readonly<
  Record<TerrainVisualKey, string>
> = {
  clear: '#9da574',
  'light-woods': '#929b69',
  'heavy-woods': '#76825a',
  'light-building': '#a7a297',
  'medium-building': '#a29d92',
  'heavy-building': '#9b968b',
  'hardened-building': '#928e84',
  'bunker-building': '#928e84',
  'shallow-water': '#8aa3a0',
  'deep-water': '#4d6b78',
  rough: '#a69a78',
  rubble: '#9a8f7e',
  pavement: '#a6a39a',
};

const SIMPLE_TERRAIN_VISUAL_KEYS: Readonly<
  Partial<Record<TerrainType, TerrainVisualKey>>
> = {
  [TerrainType.Clear]: 'clear',
  [TerrainType.Pavement]: 'pavement',
  [TerrainType.Rough]: 'rough',
  [TerrainType.Rubble]: 'rubble',
  [TerrainType.LightWoods]: 'light-woods',
  [TerrainType.HeavyWoods]: 'heavy-woods',
};

/**
 * Resolve a terrain feature's visual key from `(type, level)`.
 *
 * Returns `null` for terrain types with no art (sand, mud, snow, ice,
 * swamp, road, bridge, fire, smoke). Callers should fall back to the flat
 * color for those types.
 */
export function visualKeyFor(
  type: TerrainType,
  level: number = 0,
): TerrainVisualKey | null {
  const simpleKey = SIMPLE_TERRAIN_VISUAL_KEYS[type];
  if (simpleKey) return simpleKey;
  // Jungle looks like woods of its level.
  if (type === TerrainType.Jungle)
    return level >= 2 ? 'heavy-woods' : 'light-woods';
  if (type === TerrainType.Water) return waterVisualKey(level);
  if (type === TerrainType.Building) return buildingVisualKey(level);
  // road, sand, mud, snow, ice, swamp, bridge, fire, smoke
  return null;
}

/** The visual key of a feature: a bunker has its own, others by type and level. */
export const visualKeyOf = (
  feature: ITerrainFeature,
): TerrainVisualKey | null =>
  isBunker(feature)
    ? 'bunker-building'
    : visualKeyFor(feature.type, feature.level);

function waterVisualKey(level: number): TerrainVisualKey {
  // Why: BattleTech water depth 0-1 is wade-able (shallow); depth 2+
  // drops a mech to prone / submerges infantry entirely (deep).
  return level >= 2 ? 'deep-water' : 'shallow-water';
}

function buildingVisualKey(level: number): TerrainVisualKey {
  // Why: BattleTech building CF tiers: level 1 light (CF 15), 2 medium
  // (CF 40), 3 heavy (CF 90), 4+ hardened (CF 150). We encode tier via
  // the `level` field rather than CF because CF values are pre-damage state.
  if (level >= 4) return 'hardened-building';
  if (level === 3) return 'heavy-building';
  if (level === 2) return 'medium-building';
  return 'light-building';
}

/**
 * SVG symbol id for a given visual key. Matches the id emitted by
 * `TerrainSymbolDefs`; consumers reference it via `<use href="#...">`.
 */
export function symbolIdFor(key: TerrainVisualKey): string {
  return `terrain-${key}`;
}
