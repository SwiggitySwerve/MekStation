/**
 * Shared plate types and mirroring helpers for the mech miniature geometry.
 *
 * Coordinates are centred on the piece (0,0), with the front pointing north
 * (-y), at weight scale 1. The renderer scales and offsets them into the
 * 200-unit sprite viewBox.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 *        §Homemade Silhouette Sprite Catalog
 */

export type Pt = readonly [number, number];

/** How a plate is painted. `hull`/`plate`/`dark` derive from the side tint. */
export enum MiniTone {
  Plate = 'plate',
  Hull = 'hull',
  Dark = 'dark',
  Metal = 'metal',
  Accent = 'accent',
  Visor = 'visor',
}

/**
 * A facet drawn over a plate: `light` > 0 lightens, < 0 darkens; `accent`
 * paints it in the team accent instead (trim bands).
 */
export interface IMiniFacet {
  readonly pts: readonly Pt[];
  readonly light: number;
  readonly accent?: boolean;
}

export interface IMiniPart {
  /** `data-part` name; parts without one are anonymous detail plates. */
  readonly kind?: string;
  readonly tone: MiniTone;
  readonly pts: readonly Pt[];
  readonly facets?: readonly IMiniFacet[];
}

export const mirrorPts = (pts: readonly Pt[]): Pt[] =>
  pts.map(([x, y]) => [-x, y] as Pt);

export function pair(part: IMiniPart): IMiniPart[] {
  return [
    part,
    {
      ...part,
      pts: mirrorPts(part.pts),
      facets: part.facets?.map((f) => ({ ...f, pts: mirrorPts(f.pts) })),
    },
  ];
}
