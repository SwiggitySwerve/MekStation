/**
 * MechMiniature — paints one top-down tabletop 'Mech piece into the 200-unit
 * sprite viewBox: footprint base with a team rim, grounded shadow, dark
 * keyline, faceted armour plates, lit visor and a facing marker.
 *
 * Plates fill with `currentColor` (the side tint set by `MechSprite`) and are
 * shaded with translucent black/white facets, so any tint — including the
 * destroyed grey and caller overrides — keeps the same modelling. Nothing
 * here emits an `id`, so any number of pieces can share one map SVG.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 *        §Homemade Silhouette Sprite Catalog
 *        §Built-in Facing Indicator
 *        §Side Tint and Selection Ring
 */

import React from 'react';

import type { ChassisArchetype, SpriteWeightBucket } from '@/types/gameplay';

import {
  type IMiniPart,
  type Pt,
  MiniTone,
  buildMiniatureParts,
} from './mechMiniatureGeometry';
import {
  type IMiniaturePalette,
  type MiniatureProfile,
  miniatureScale,
} from './mechMiniatureProfiles';

const C = 100;
const BASE_RADIUS = 78;
const BASE_RIM_WIDTH = 6;
/** Invisible symmetric bounds so `transform-box: fill-box` rotates about C. */
const BOUNDS_RADIUS = 92;
/** World-space shadow offset (down-right), in viewBox units. */
const SHADOW_WORLD: Pt = [5, 7];
const KEYLINE_WIDTH = 7;
const SEAM_WIDTH = 1.4;
const METAL = '#5d6778';

const TONE_SHADE: Record<MiniTone, number> = {
  [MiniTone.Plate]: 0,
  [MiniTone.Hull]: -0.22,
  [MiniTone.Dark]: -0.52,
  [MiniTone.Metal]: 0,
  [MiniTone.Accent]: 0,
  [MiniTone.Visor]: 0,
};

const round = (n: number, places = 1): number => {
  const k = 10 ** places;
  return Math.round(n * k) / k;
};

function toPoints(pts: readonly Pt[], scale: number): string {
  return pts
    .map(([x, y]) => `${round(C + x * scale)},${round(C + y * scale)}`)
    .join(' ');
}

function toneFill(tone: MiniTone, palette: IMiniaturePalette): string {
  if (tone === MiniTone.Accent) return palette.accent;
  if (tone === MiniTone.Visor) return palette.visor;
  if (tone === MiniTone.Metal) return METAL;
  return 'currentColor';
}

/** Shadow offset in the rotated frame so the light stays fixed on the map. */
export function localShadowOffset(rotationDeg: number): Pt {
  const rad = (rotationDeg * Math.PI) / 180;
  const [wx, wy] = SHADOW_WORLD;
  return [
    round(wx * Math.cos(rad) + wy * Math.sin(rad), 4),
    round(-wx * Math.sin(rad) + wy * Math.cos(rad), 4),
  ];
}

function Plate({
  part,
  scale,
  palette,
}: {
  readonly part: IMiniPart;
  readonly scale: number;
  readonly palette: IMiniaturePalette;
}): React.ReactElement {
  const points = toPoints(part.pts, scale);
  const shade = TONE_SHADE[part.tone];
  const lit = part.tone === MiniTone.Plate || part.tone === MiniTone.Hull;
  const edge = lit
    ? toPoints([part.pts[part.pts.length - 1], part.pts[0], part.pts[1]], scale)
    : null;
  return (
    <g>
      <polygon
        data-part={part.kind}
        points={points}
        fill={toneFill(part.tone, palette)}
        stroke={palette.keyline}
        strokeWidth={SEAM_WIDTH}
        strokeLinejoin="round"
      />
      {shade !== 0 && (
        <polygon points={points} fill="#000" fillOpacity={-shade} />
      )}
      {part.facets?.map((facet, i) => (
        <polygon
          key={i}
          points={toPoints(facet.pts, scale)}
          fill={
            facet.accent ? palette.accent : facet.light > 0 ? '#fff' : '#000'
          }
          fillOpacity={facet.accent ? 1 : Math.abs(facet.light)}
        />
      ))}
      {edge && (
        <polyline
          points={edge}
          fill="none"
          stroke="#fff"
          strokeOpacity={0.6}
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {part.tone === MiniTone.Visor && (
        <polygon
          points={toPoints(part.pts.slice(0, 3), scale)}
          fill="#fff"
          fillOpacity={0.7}
        />
      )}
    </g>
  );
}

export interface MechMiniatureProps {
  readonly archetype: ChassisArchetype;
  readonly weight: SpriteWeightBucket;
  readonly profile: MiniatureProfile;
  readonly palette: IMiniaturePalette;
  readonly rotationDeg: number;
}

export interface IMiniatureLayout {
  readonly parts: readonly IMiniPart[];
  readonly scale: number;
  /** Widest painted extent of the piece, in viewBox units. */
  readonly span: number;
}

export function miniatureLayout(
  archetype: ChassisArchetype,
  weight: SpriteWeightBucket,
  profile: MiniatureProfile,
): IMiniatureLayout {
  const parts = buildMiniatureParts({ profile, archetype });
  const scale = miniatureScale(weight, archetype);
  const reach = Math.max(
    ...parts.flatMap((p) => p.pts.map(([x]) => Math.abs(x))),
  );
  return { parts, scale, span: Math.round(reach * scale * 2) };
}

/** Paints the miniature's SVG children in sprite-viewBox coordinates. */
export function MechMiniature({
  archetype,
  weight,
  profile,
  palette,
  rotationDeg,
}: MechMiniatureProps): React.ReactElement {
  const { parts, scale } = React.useMemo(
    () => miniatureLayout(archetype, weight, profile),
    [archetype, weight, profile],
  );
  const [sx, sy] = localShadowOffset(rotationDeg);
  const outlines = parts.map((part, i) => (
    <polygon key={i} points={toPoints(part.pts, scale)} />
  ));

  return (
    <g pointerEvents="none" aria-hidden="true">
      <circle
        data-part="bounds"
        cx={C}
        cy={C}
        r={BOUNDS_RADIUS}
        fill="none"
        stroke="none"
      />
      <g data-part="base">
        <circle
          cx={C}
          cy={C}
          r={BASE_RADIUS}
          fill={palette.base}
          fillOpacity={0.82}
        />
        <circle
          data-part="base-rim"
          cx={C}
          cy={C}
          r={BASE_RADIUS}
          fill="none"
          stroke={palette.accent}
          strokeWidth={BASE_RIM_WIDTH}
        />
        <circle
          cx={C}
          cy={C}
          r={BASE_RADIUS + BASE_RIM_WIDTH / 2 + 1}
          fill="none"
          stroke={palette.keyline}
          strokeWidth={2}
        />
        <circle
          cx={C}
          cy={C}
          r={BASE_RADIUS - BASE_RIM_WIDTH / 2 - 1}
          fill="none"
          stroke="#000"
          strokeOpacity={0.45}
          strokeWidth={2}
        />
      </g>
      <g
        data-part="shadow"
        transform={`translate(${sx} ${sy})`}
        fill="#000"
        fillOpacity={0.45}
        stroke="#000"
        strokeOpacity={0.45}
        strokeWidth={4}
        strokeLinejoin="round"
      >
        {outlines}
      </g>
      <g
        data-part="keyline"
        fill={palette.keyline}
        stroke={palette.keyline}
        strokeWidth={KEYLINE_WIDTH}
        strokeLinejoin="round"
      >
        {outlines}
      </g>
      <g data-part="hull">
        {parts.map((part, i) => (
          <Plate key={i} part={part} scale={scale} palette={palette} />
        ))}
      </g>
      <polygon
        data-part="facing-marker"
        points={`${C},${C - BASE_RADIUS - 10} ${C + 13},${C - BASE_RADIUS + 9} ${C},${C - BASE_RADIUS + 4} ${C - 13},${C - BASE_RADIUS + 9}`}
        fill={palette.accent}
        stroke={palette.keyline}
        strokeWidth={2.5}
        strokeLinejoin="round"
      />
    </g>
  );
}
