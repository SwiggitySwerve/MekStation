/**
 * Reference-stable WeakMap memo over disclosed section omission and real artist
 * surface segmentation, keeping Tabletop SVG raster caches and Orbit 3D
 * WeakMap geometry caches stable across re-renders with zero refetch on
 * subsequent limb losses.
 */
import type { IMiniatureSurface } from '../miniatureAssets/format';
import type {
  IChassisHardpointTable,
  ISectionCut,
} from '../miniatureHierarchy/hardpoints';
import type { IFittedAssembly } from '../miniatureSwaps/assembleFitted';
import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';
import type { IMechPart } from '../tabletop/mechKitParts';

import { assembleCustomMount } from '../miniatureAssets/assembleCustomMount';
import { partsFromSurfaces } from '../miniatureAssets/decode';
import { segmentBodySurfaces } from '../miniatureHierarchy/bodySegmentation';
import {
  omitSectionParts,
  SectionId,
} from '../miniatureHierarchy/sectionHierarchy';
import { assembleFitted } from '../miniatureSwaps/assembleFitted';
import { boardScale } from './boardScale';

export type ArtistSurfaceSource =
  | {
      readonly kind: 'surfaces';
      readonly assetId: string;
      readonly surfaces: readonly IMiniatureSurface[];
      readonly sectionCuts?: readonly ISectionCut[];
      readonly tonnage: number;
    }
  | {
      readonly kind: 'custom';
      readonly assetId: string;
      readonly bodySurfaces: readonly IMiniatureSurface[];
      readonly table: IChassisHardpointTable;
      readonly loadout: readonly IMiniatureMount[];
      readonly tonnage: number;
    }
  | (Omit<IFittedAssembly, 'omittedSections'> & {
      readonly kind: 'fitted';
      readonly tonnage: number;
    });

/** Sections that look worse with a repaired cut, some only together with another
 * lost section. The guessed plane slices a gun or an armor plate lengthwise. A
 * print leaves this list when it gets cuts of its own. */
export const UNREPAIRED: Readonly<
  Record<string, readonly SectionId[] | undefined>
> = {
  'ares-ars-v1d-hephaestus': [SectionId.LEFT_UPPER_ARM],
  'assassin-asn-22': [SectionId.LEFT_UPPER_ARM],
  'assassin-asn-24': [SectionId.LEFT_UPPER_ARM],
  'bishamon-bsn-3k': [SectionId.RIGHT_THIGH],
  'firestarter-fs9-oa': [SectionId.HEAD],
  'firestarter-fs9-ob': [SectionId.LEFT_TORSO, SectionId.RIGHT_TORSO],
  'firestarter-fs9-oe': [SectionId.LEFT_TORSO],
  'mad-cat-iii-standard': [SectionId.RIGHT_TORSO],
  'mongoose-mon-66b': [SectionId.LEFT_UPPER_ARM],
  'preta-c-prt-ou-exanimus': [SectionId.HEAD],
  'rifleman-primitive-50-t': [
    SectionId.LEFT_UPPER_ARM,
    SectionId.RIGHT_UPPER_ARM,
  ],
  'shootist-st-9c': [SectionId.LEFT_TORSO],
  'super-wasp-standard': [SectionId.HEAD],
  'verfolger-vr5-r': [SectionId.HEAD, SectionId.LEFT_TORSO],
  'victor-vtr-10s': [SectionId.RIGHT_UPPER_ARM],
};

const cache = new WeakMap<
  readonly IMechPart[],
  Map<string, readonly IMechPart[]>
>();

const artistSources = new WeakMap<readonly IMechPart[], ArtistSurfaceSource>();

/** Associates raw artist surface metadata with an intact loaded parts array so
 * `omittedParts` can segment or re-assemble the real artist mesh on disclosed
 * section loss without refetching. Returns `parts` unchanged. */
export function registerArtistSurfaces<T extends IMechPart>(
  parts: readonly T[],
  source: ArtistSurfaceSource,
): readonly T[] {
  artistSources.set(parts, source);
  return parts;
}

/** Returns `parts` itself when `omitted` is empty, otherwise returns a cached
 * segmented/filtered array keyed by `(parts, omitted.join(','))`. */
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

  const source = artistSources.get(parts);
  let next: readonly IMechPart[];
  if (source?.kind === 'surfaces') {
    const segmented = segmentBodySurfaces(
      source.surfaces,
      omitted,
      source.sectionCuts,
      { repair: true, unrepaired: UNREPAIRED[source.assetId] },
    );
    next = boardScale(
      partsFromSurfaces(source.assetId, segmented.surfaces),
      source.tonnage,
    );
  } else if (source?.kind === 'custom') {
    const assembled = assembleCustomMount({
      assetId: source.assetId,
      level: 'board',
      bodySurfaces: source.bodySurfaces,
      table: source.table,
      loadout: source.loadout,
      omittedSections: omitted,
      repair: true,
      tonnage: source.tonnage,
    });
    next = boardScale(assembled.parts, source.tonnage);
  } else if (source?.kind === 'fitted') {
    next = boardScale(
      assembleFitted({ ...source, omittedSections: omitted }),
      source.tonnage,
    );
  } else {
    next = omitSectionParts(parts, omitted);
  }

  byKey.set(key, next);
  return next as readonly T[];
}
