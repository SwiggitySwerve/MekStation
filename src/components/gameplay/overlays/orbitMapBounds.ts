import type { ILabelRect } from '../tabletop/labelTypes';

/** Projected bounds in CSS pixels from the scene origin. Each nameplate
 * owns its figure's bounds even if the name is hidden. The canvas owns
 * the first plotted hex, which has no separate DOM element. */
export const orbitMapBounds = new WeakMap<Element, ILabelRect>();
