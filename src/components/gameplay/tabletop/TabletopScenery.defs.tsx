/**
 * Shared defs for tabletop scenery: one soft contact shadow, cylinder
 * gradients and screen-upright faceted trees and stones. Round props look
 * the same from every heading and the light is fixed to the screen, so one
 * symbol per variant serves every camera turn; each hex adds only `<use>`.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import React from 'react';

import { SCENERY_ROCK_VARIANTS } from './sceneryModel';
import {
  SCENERY_ROCK,
  SCENERY_SHADOW,
  SCENERY_TANK,
  SCENERY_TREES,
  SCENERY_TRUNK,
  shadeColor,
} from './sceneryPalette';

export const SCENERY_SHADOW_ID = 'tabletop-scenery-shadow';
const SHADOW_GRADIENT_ID = 'tabletop-scenery-shadow-fade';

export function sceneryTreeId(variant: number): string {
  return `tabletop-scenery-tree-${variant}`;
}

export function sceneryRockId(variant: number): string {
  return `tabletop-scenery-rock-${variant}`;
}

export function sceneryCylinderGradientId(variant: number): string {
  return `tabletop-scenery-cylinder-${variant}`;
}

/** Tree symbols are 10 units tall from base (0) to tip (-10). */
export const SCENERY_TREE_SYMBOL_HEIGHT = 10;

const TANK_TINTS: readonly string[] = [SCENERY_TANK, '#aeb8a8'];

function points(list: readonly (readonly [number, number])[]): string {
  return list.map(([x, y]) => `${x},${y}`).join(' ');
}

/** A tier is a cone seen from above: lit left half, shaded right half. */
function PineTier({
  apex,
  base,
  half,
  color,
}: {
  apex: number;
  base: number;
  half: number;
  color: string;
}): React.ReactElement {
  const belly = base + half * 0.32;
  return (
    <>
      <polygon
        points={points([
          [0, apex],
          [-half, base],
          [0, belly],
        ])}
        fill={shadeColor(color, 1.14)}
      />
      <polygon
        points={points([
          [0, apex],
          [0, belly],
          [half, base],
        ])}
        fill={shadeColor(color, 0.76)}
      />
    </>
  );
}

function Pine({
  id,
  color,
}: {
  id: string;
  color: string;
}): React.ReactElement {
  return (
    <g id={id}>
      <rect x={-0.45} y={-1.8} width={0.9} height={2.1} fill={SCENERY_TRUNK} />
      <PineTier apex={-6.3} base={-1.3} half={4.4} color={color} />
      <PineTier
        apex={-8.4}
        base={-3.9}
        half={3.4}
        color={shadeColor(color, 1.04)}
      />
      <PineTier
        apex={-10}
        base={-6.4}
        half={2.3}
        color={shadeColor(color, 1.08)}
      />
    </g>
  );
}

function Broadleaf({
  id,
  color,
}: {
  id: string;
  color: string;
}): React.ReactElement {
  const crown = points([
    [-1.6, -9.6],
    [1.7, -9.7],
    [4.1, -7.6],
    [4.3, -4.4],
    [2.2, -2.2],
    [-2.1, -2.2],
    [-4.2, -4.3],
    [-4.1, -7.5],
  ]);
  return (
    <g id={id}>
      <rect x={-0.55} y={-2.8} width={1.1} height={3.1} fill={SCENERY_TRUNK} />
      <polygon points={crown} fill={shadeColor(color, 0.8)} />
      <polygon
        points={points([
          [-1.6, -9.6],
          [1.7, -9.7],
          [2.4, -6.4],
          [-1.2, -4.6],
          [-4.2, -4.3],
          [-4.1, -7.5],
        ])}
        fill={shadeColor(color, 1.08)}
      />
      <polygon
        points={points([
          [-1.6, -9.6],
          [1.7, -9.7],
          [0.4, -7.6],
          [-2.4, -7.3],
        ])}
        fill={shadeColor(color, 1.28)}
      />
    </g>
  );
}

/** Stones span x -1..1 with their contact line at y 0. */
const ROCK_OUTLINES: readonly (readonly (readonly [number, number])[])[] = [
  [
    [-1, 0.1],
    [-0.85, -0.55],
    [-0.2, -0.95],
    [0.55, -0.8],
    [1, -0.2],
    [0.75, 0.3],
    [-0.4, 0.38],
  ],
  [
    [-0.95, 0.2],
    [-0.6, -0.7],
    [0.3, -1.05],
    [0.95, -0.45],
    [0.9, 0.2],
    [0.1, 0.4],
  ],
  [
    [-1, 0],
    [-0.5, -0.6],
    [0.2, -0.7],
    [0.95, -0.35],
    [1, 0.15],
    [0.3, 0.38],
    [-0.6, 0.3],
  ],
  [
    [-0.8, 0.25],
    [-1, -0.3],
    [-0.35, -0.9],
    [0.45, -0.95],
    [0.9, -0.3],
    [0.6, 0.3],
  ],
];

function Rock({
  id,
  variant,
}: {
  id: string;
  variant: number;
}): React.ReactElement {
  const outline = ROCK_OUTLINES[variant % ROCK_OUTLINES.length];
  const top = outline.reduce((best, p) => (p[1] < best[1] ? p : best));
  // Weathered facets: lit cap to the upper left, mid flank, dark right side.
  const tone = shadeColor(SCENERY_ROCK, variant % 2 === 0 ? 1 : 0.94);
  return (
    <g id={id}>
      <polygon points={points(outline)} fill={shadeColor(tone, 0.74)} />
      <polygon
        points={points([
          outline[0],
          outline[1],
          top,
          [top[0] + 0.15, -0.05],
          [-0.3, 0.22],
        ])}
        fill={shadeColor(tone, 0.98)}
      />
      <polygon
        points={points([
          [top[0] - 0.45, top[1] + 0.25],
          top,
          [top[0] + 0.5, top[1] + 0.22],
          [top[0] + 0.05, top[1] + 0.55],
        ])}
        fill={shadeColor(tone, 1.22)}
      />
    </g>
  );
}

/** Mounted once inside the board's `<defs>` by the map root. */
export function TabletopSceneryDefs(): React.ReactElement {
  return (
    <>
      <radialGradient id={SHADOW_GRADIENT_ID}>
        <stop offset="0%" stopColor={SCENERY_SHADOW} stopOpacity={0.42} />
        <stop offset="62%" stopColor={SCENERY_SHADOW} stopOpacity={0.2} />
        <stop offset="100%" stopColor={SCENERY_SHADOW} stopOpacity={0} />
      </radialGradient>
      <circle
        id={SCENERY_SHADOW_ID}
        r={1}
        fill={`url(#${SHADOW_GRADIENT_ID})`}
      />
      {TANK_TINTS.map((tint, variant) => (
        <linearGradient key={tint} id={sceneryCylinderGradientId(variant)}>
          <stop offset="0%" stopColor={shadeColor(tint, 0.92)} />
          <stop offset="28%" stopColor={shadeColor(tint, 1.16)} />
          <stop offset="70%" stopColor={shadeColor(tint, 0.84)} />
          <stop offset="100%" stopColor={shadeColor(tint, 0.68)} />
        </linearGradient>
      ))}
      <Pine id={sceneryTreeId(0)} color={SCENERY_TREES[0]} />
      <Pine id={sceneryTreeId(1)} color={SCENERY_TREES[1]} />
      <Broadleaf id={sceneryTreeId(2)} color={SCENERY_TREES[2]} />
      {Array.from({ length: SCENERY_ROCK_VARIANTS }, (_, variant) => (
        <Rock key={variant} id={sceneryRockId(variant)} variant={variant} />
      ))}
    </>
  );
}

export const SCENERY_TANK_TOPS: readonly string[] = TANK_TINTS.map((tint) =>
  shadeColor(tint, 1.12),
);
