/** Frontal area used for fitting, in model units at scale one.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { ModuleStyle } from '../miniatureAssets/weapons';
import type { IWeaponShape } from './fittings';

export function weaponFace({ box: [lo, hi] }: IWeaponShape): number {
  return (hi[0] - lo[0]) * (hi[2] - lo[2]);
}

// Compact alternatives fill narrow gaps. They must not make the whole style
// rank as a smaller gun, which displaces a torso laser on the Dragonfly H.
const SIZE_REFERENCES: Partial<Record<ModuleStyle, string>> = {
  'pulse.s1': 'pulse-sidecar-eye',
};

/** Use the full-size reference where one is specified and present.
 * Otherwise use the middle area so a single outlier has little effect. */
export function usualWeaponFaces(
  shapes: readonly IWeaponShape[],
): ReadonlyMap<ModuleStyle, number> {
  const all = new Map<ModuleStyle, number[]>();
  const reference = new Map<ModuleStyle, number>();
  for (const shape of shapes) {
    const list = all.get(shape.style) ?? [];
    const area = weaponFace(shape);
    if (shape.id === SIZE_REFERENCES[shape.style])
      reference.set(shape.style, area);
    list.push(area);
    all.set(shape.style, list);
  }
  return new Map(
    [...all].map(([style, list]) => [
      style,
      reference.get(style) ??
        list.sort((a, b) => a - b)[Math.floor(list.length / 2)],
    ]),
  );
}
