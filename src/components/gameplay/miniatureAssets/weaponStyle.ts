/**
 * Deterministic total mapper from any BattleTech equipment mount to one of
 * the 122 reviewed `ModuleStyle` keys, delegating classification to the single
 * `mountStyle` owner.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { normalizeWeaponKey } from '@/utils/effects/weaponEffectMap';

import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';
import type { IStyleParts, ModuleStyle } from './weapons';

import { mountStyle } from '../miniatureWorkshop/loadout/mountStyle';
import { isModuleStyle, MODULE_STYLES, parseStyle } from './weapons';
import { WEAPON_SIZES } from './weaponSize';

interface IParsedModuleEntry {
  readonly style: ModuleStyle;
  readonly parts: IStyleParts;
}

const CATALOG_ENTRIES: readonly IParsedModuleEntry[] = MODULE_STYLES.map(
  (style) => ({ style, parts: parseStyle(style) }),
);

const WEAPON_FAMILIES: ReadonlySet<string> = new Set(
  CATALOG_ENTRIES.map((entry) => entry.parts.family),
);

function buildKey(
  family: string,
  size: number,
  variant?: string,
  rating?: number,
): string {
  const tokens: string[] = [family];
  if (variant) tokens.push(variant);
  tokens.push('s' + size);
  if (rating !== undefined) tokens.push('r' + rating);
  return tokens.join('.');
}

function nearestByRating(
  candidates: readonly IParsedModuleEntry[],
  targetRating: number,
  targetSize: number,
): ModuleStyle | undefined {
  let best: IParsedModuleEntry | undefined;
  let bestRatingDiff = Infinity;
  let bestSizeDiff = Infinity;
  for (const entry of candidates) {
    if (entry.parts.rating === undefined) continue;
    const ratingDiff = Math.abs(entry.parts.rating - targetRating);
    const sizeDiff = Math.abs(entry.parts.size - targetSize);
    if (
      ratingDiff < bestRatingDiff ||
      (ratingDiff === bestRatingDiff && sizeDiff < bestSizeDiff)
    ) {
      best = entry;
      bestRatingDiff = ratingDiff;
      bestSizeDiff = sizeDiff;
    }
  }
  return best?.style;
}

function nearestBySize(
  candidates: readonly IParsedModuleEntry[],
  targetSize: number,
): ModuleStyle | undefined {
  let best: IParsedModuleEntry | undefined;
  let bestSizeDiff = Infinity;
  for (const entry of candidates) {
    const sizeDiff = Math.abs(entry.parts.size - targetSize);
    if (sizeDiff < bestSizeDiff) {
      best = entry;
      bestSizeDiff = sizeDiff;
    }
  }
  return best?.style;
}

/** Maps any BattleTech equipment mount to one of the 122 reviewed
 * `ModuleStyle` keys, or `undefined` for internal or non-weapon gear. */
export function weaponModuleStyle(
  mount: Pick<IMiniatureMount, 'equipmentId' | 'name' | 'category' | 'weight'>,
): ModuleStyle | undefined {
  const classified = mountStyle({
    instanceId: '',
    location: MechLocation.CENTER_TORSO,
    equipmentId: mount.equipmentId,
    name: mount.name,
    ...(mount.category !== undefined ? { category: mount.category } : {}),
    ...(mount.weight !== undefined ? { weight: mount.weight } : {}),
  });
  if (classified.internal || !WEAPON_FAMILIES.has(classified.family)) {
    return undefined;
  }

  // The size table draws a few weapons with another module, so that a
  // heavier gun of a kind never looks smaller than a lighter one.
  // A battle roster row may hold only the plain name.
  for (const value of [mount.equipmentId, mount.name]) {
    const relabelled = WEAPON_SIZES.useStyle[normalizeWeaponKey(value)];
    if (isModuleStyle(relabelled)) return relabelled;
  }

  const { family, size, variant, rating } = classified;

  // 1. Exact key match: [family, variant?, sN, rN?]
  const exact = buildKey(family, size, variant, rating);
  if (isModuleStyle(exact)) return exact;

  // 2. Drop variant: [family, sN, rN?]
  if (variant) {
    const noVariant = buildKey(family, size, undefined, rating);
    if (isModuleStyle(noVariant)) return noVariant;
  }

  const sameFamily = CATALOG_ENTRIES.filter((e) => e.parts.family === family);
  const sameVariant = variant
    ? sameFamily.filter((e) => e.parts.variant === variant)
    : [];

  // 3. Nearest rating in (family, variant), then in (family)
  if (rating !== undefined) {
    const byVariantRating = nearestByRating(sameVariant, rating, size);
    if (byVariantRating) return byVariantRating;
    const byFamilyRating = nearestByRating(sameFamily, rating, size);
    if (byFamilyRating) return byFamilyRating;
  }

  // 4. Drop rating: [family, variant, sN] then [family, sN]
  if (rating !== undefined) {
    if (variant) {
      const varNoRating = buildKey(family, size, variant);
      if (isModuleStyle(varNoRating)) return varNoRating;
    }
    const famNoRating = buildKey(family, size);
    if (isModuleStyle(famNoRating)) return famNoRating;
  }

  // 5. Nearest size in (family, variant), then in (family)
  return nearestBySize(sameVariant, size) ?? nearestBySize(sameFamily, size);
}
