/** Board size for a fitted workshop sculpt. Workshop sculpts are authored
 * at roughly one height whatever their weight, so on the board the tonnage
 * carries the size step. The scale is uniform about the base centre, so
 * proportions, tilt, mounts and the upper/lower split are kept.
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
 */
import type { IMechPart } from '../tabletop/mechKitParts';

import { scaleMechParts } from '../tabletop/mechKit';

/** Factor at 100 t, 1% under the largest curve that keeps every sculpt and
 * real stock loadout off the diagonal neighbours' plinths (screen x 34.4).
 * The Marauder MAD-3D and Atlas AS7-K4 arm weapons set that limit. */
const ASSAULT_FACTOR = 1.02;
const ASSAULT_TONS = 100;
/** Every 5 t step up to 100 t is at least 1% larger. A 20 t body is about
 * two thirds the size of a 100 t one. */
const EXPONENT = 0.25;

/** Uniform board scale for a body of `tonnage` tons. */
export function boardScaleFactor(tonnage: number): number {
  if (!Number.isFinite(tonnage) || tonnage <= 0) {
    throw new RangeError('Invalid tonnage ' + String(tonnage));
  }
  return ASSAULT_FACTOR * (tonnage / ASSAULT_TONS) ** EXPONENT;
}

/** Scale a fitted sculpt for the board. Returns a new list each call;
 * the caller memoises it so the shared geometry cache keeps its key. */
export function boardScale<T extends IMechPart>(
  parts: readonly T[],
  tonnage: number,
): readonly T[] {
  return scaleMechParts(parts, boardScaleFactor(tonnage));
}
