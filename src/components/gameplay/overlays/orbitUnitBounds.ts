import type { ILabelRect } from '../tabletop/labelTypes';

/** The space Orbit reserves for a visible miniature, in CSS pixels from
 * the scene origin. The name may have no room even when the figure does. */
export const orbitUnitBounds = new WeakMap<Element, ILabelRect>();
