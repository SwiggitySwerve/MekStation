import type { ITerrainFeature } from '@/types/gameplay';

import { TERRAIN_COLORS } from '@/constants/terrain';
import { TerrainType } from '@/types/gameplay';
import {
  TerrainVisualKey,
  visualKeyFor,
} from '@/utils/terrain/terrainVisualMap';

import { needsIllustratedGround } from './TerrainCartography.model';

export interface TerrainArtStack {
  readonly base: TerrainVisualKey | null;
  readonly secondary: TerrainVisualKey | null;
}

const EMPTY_STACK: TerrainArtStack = { base: null, secondary: null };

const SECONDARY_VISUAL_KEYS = new Set<TerrainVisualKey>([
  'light-woods',
  'heavy-woods',
  'light-building',
  'medium-building',
  'heavy-building',
  'hardened-building',
  'rubble',
]);

const BUILDING_VISUAL_KEYS = new Set<TerrainVisualKey>([
  'light-building',
  'medium-building',
  'heavy-building',
  'hardened-building',
]);

function defaultBaseFor(secondary: TerrainVisualKey): TerrainVisualKey {
  return BUILDING_VISUAL_KEYS.has(secondary) ? 'pavement' : 'clear';
}

function resolveRubbleStack(
  features: readonly ITerrainFeature[],
  rubbleFeature: ITerrainFeature,
): TerrainArtStack {
  const pavementFeature = features.find(
    (feature) => feature.type === TerrainType.Pavement,
  );
  return {
    base: pavementFeature
      ? visualKeyFor(pavementFeature.type, pavementFeature.level)
      : null,
    secondary: visualKeyFor(rubbleFeature.type, rubbleFeature.level),
  };
}

function resolveStack(features: readonly ITerrainFeature[]): TerrainArtStack {
  const rubbleFeature = features.find(
    (feature) => feature.type === TerrainType.Rubble,
  );
  if (rubbleFeature) return resolveRubbleStack(features, rubbleFeature);

  let base: TerrainVisualKey | null = null;
  let secondary: TerrainVisualKey | null = null;

  for (const feature of features) {
    const key = visualKeyFor(feature.type, feature.level);
    if (!key) continue;
    if (SECONDARY_VISUAL_KEYS.has(key)) {
      secondary = key;
    } else {
      base = key;
    }
  }

  return {
    base: secondary && !base ? defaultBaseFor(secondary) : base,
    secondary,
  };
}

export function resolveTerrainStack(
  features: readonly ITerrainFeature[] | undefined,
): TerrainArtStack {
  return features && features.length > 0 ? resolveStack(features) : EMPTY_STACK;
}

/**
 * Stack drawn on the illustrated SVG board. Roads and textured terrain
 * without a visual key (fields, sand, swamp, ...) sit on drawn clear
 * ground instead of a flat colour. `resolveTerrainStack` stays the
 * shared resolver for other consumers (3D colours, board surround).
 */
export function resolveBoardTerrainStack(
  features: readonly ITerrainFeature[] | undefined,
): TerrainArtStack {
  const stack = resolveTerrainStack(features);
  if (stack.base || !needsIllustratedGround(features)) return stack;
  return { ...stack, base: 'clear' };
}

export function flatFillFor(
  feature: ITerrainFeature | undefined,
): string | null {
  if (!feature) return null;
  return TERRAIN_COLORS[feature.type] ?? null;
}
