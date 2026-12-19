/**
 * Reference-stable WeakMap memo over `omitSectionParts`, keeping Tabletop SVG
 * raster caches and Orbit 3D WeakMap geometry caches stable across re-renders.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/tactical-map-interface/spec.md
 */
import type { SectionId } from '../miniatureHierarchy/sectionHierarchy';
import type { IMechPart } from '../tabletop/mechKitParts';

import { omitSectionParts } from '../miniatureHierarchy/sectionHierarchy';

const cache = new WeakMap<
  readonly IMechPart[],
  Map<string, readonly IMechPart[]>
>();

/** Returns `parts` itself when `omitted` is empty, otherwise returns a cached
 * filtered array keyed by `(parts, omitted.join(','))`. */
export function omittedParts<T extends IMechPart>(
  parts: readonly T[],
  omitted: readonly SectionId[],
): readonly T[] {
  if (omitted.length === 0) return parts;
  const key = omitted.join(',');
  let byKey = cache.get(parts);
  if (!byKey) {
    byKey = new Map();
    cache.set(parts, byKey);
  }
  const hit = byKey.get(key);
  if (hit) return hit as readonly T[];
  const filtered = omitSectionParts(parts, omitted);
  byKey.set(key, filtered);
  return filtered;
}
