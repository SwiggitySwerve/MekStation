/**
 * Authored palette and facet lighting for original tabletop scenery art.
 * Muted miniature-terrain colours; one directional light fixed to the screen
 * (upper left, above) so every camera heading reads the same way.
 */
import {
  TABLETOP_DEPTH,
  TABLETOP_VERTICAL,
} from '@/components/gameplay/HexMapDisplay/projection';

import { mixTabletopColor } from './tabletopColor';

export const SCENERY_WALLS: readonly string[] = [
  '#d8ccb2',
  '#c8b38f',
  '#b7bec1',
  '#c6aa90',
  '#d3bd89',
  '#a9ada3',
];

export const SCENERY_ROOFS: readonly string[] = [
  '#a5654b',
  '#5f6e7c',
  '#6e7b55',
  '#4e5157',
  '#8b5d3f',
  '#5c7873',
];

export const SCENERY_CONCRETE: readonly string[] = [
  '#9b978d',
  '#88837a',
  '#a8a397',
];

/** Dark and yellow-edged, as the 2D map draws a bunker. */
export const SCENERY_BUNKER = {
  wall: '#4a4e53',
  roof: '#33363a',
  edge: '#e0b73b',
  slit: '#0c0d0f',
} as const;
/** Width of the yellow edge. */
export const SCENERY_BUNKER_EDGE = 1.5;

export const SCENERY_TREES: readonly string[] = [
  '#4f7b4a',
  '#3d6244',
  '#6d8b46',
];
export const SCENERY_TRUNK = '#5b4636';
export const SCENERY_ROCK = '#8e8a7f';
export const SCENERY_TANK = '#b9bdb6';
export const SCENERY_TANK_BAND = '#8a6a4c';
export const SCENERY_GLASS = '#2c3641';
export const SCENERY_LAMP = '#e3c47c';
export const SCENERY_SHADOW = '#10161d';

/** Toward-light unit vector in the camera frame: x right, y toward viewer, z up. */
export const TABLETOP_LIGHT = (() => {
  const v = [-0.55, 0.15, 0.82];
  const n = Math.hypot(v[0], v[1], v[2]);
  return v.map((c) => c / n) as [number, number, number];
})();

/** Toward-viewer direction for the 0.76 orthographic tilt. */
export const SCENERY_VIEW: readonly [number, number, number] = [
  0,
  TABLETOP_VERTICAL,
  TABLETOP_DEPTH,
];

/** Lambert brightness with ambient fill, for a camera-frame unit normal. */
export function facetBrightness(
  normal: readonly [number, number, number],
): number {
  const lambert = Math.max(
    0,
    normal[0] * TABLETOP_LIGHT[0] +
      normal[1] * TABLETOP_LIGHT[1] +
      normal[2] * TABLETOP_LIGHT[2],
  );
  return 0.66 + 0.55 * lambert;
}

const COOL_DARK = '#1b222e';
const WARM_LIGHT = '#fff6de';

/** Shade a base colour: below 1 toward a cool dark, above 1 toward warm light. */
export function shadeColor(hex: string, brightness: number): string {
  const target = brightness < 1 ? COOL_DARK : WARM_LIGHT;
  const amount = Math.min(
    1,
    Math.abs(1 - brightness) * (brightness < 1 ? 1 : 0.7),
  );
  return mixTabletopColor(hex, target, amount);
}
