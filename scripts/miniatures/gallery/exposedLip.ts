/**
 * The visible perimeter of a removable plate can be smaller than the
 * artist's casting, which passes through neighboring armor at its edge.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { Vector3 } from 'three';

import {
  isPodProfile,
  podBounds,
} from '@/components/gameplay/miniatureHierarchy/podProfile';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { isArmLocation } from '@/types/construction/mechConfigHelpers';

import type { ILauncherOutline } from './launcherOutline';
import type { IRemoval } from './types';

import { plateRoll } from './pods';

/** Only the shared fit changes. Keep the recorded lip, all six measured
 * mouths and the arm's cant. Split the free strip between the nearest
 * obstruction and the stock mouths, leaving room for the sleeve returns. */
export function insetExposedPlate(
  root: IRemoval,
  points: readonly Vector3[],
): ILauncherOutline | undefined {
  const face = root.face;
  if (
    root.rear ||
    !points.length ||
    face?.wells?.length !== 6 ||
    face.outline.length !== 8 ||
    face.wells.some((w) => w.extension)
  )
    return;
  const angle = plateRoll(face.outline);
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const local = (x: number, z: number) =>
    [x * c + z * s, z * c - x * s] as const;
  const outline = face.outline.map(([x, z]) => local(x, z));
  const { width, height, bottom } = podBounds(outline);
  const wells = face.wells.map(({ x, z, radius }) => ({
    at: local(x, z),
    radius,
  }));
  const edge = points.map((p) => local(p.x, p.z));
  let fitted: typeof outline;
  if (root.kind === 'wells' && isArmLocation(root.location)) {
    // A 2x3 exposed, welded end shares its long walls with the carrier.
    // Inset all four sides equally so the new extrusion cannot coincide
    // with the old shell behind the cut, even with the arm left empty.
    if (
      height <= width ||
      !wells.every(
        ({ at: [x, z], radius }) =>
          Math.abs(Math.abs(x) - width / 4) < radius / 4 &&
          Math.min(Math.abs(z), Math.abs(Math.abs(z) - height / 3)) <
            radius / 4,
      )
    )
      return;
    const armor = Math.min(...edge.map(([x]) => Math.abs(x)));
    const stock = Math.max(
      ...wells.map(({ at: [x], radius }) => Math.abs(x) + radius),
    );
    if (!(stock < armor && armor < width / 2)) return;
    const inset = (width - armor - stock) / 2;
    fitted = outline.map(([x, z]) => [
      x * (1 - (2 * inset) / width),
      z * (1 - (2 * inset) / height),
    ]);
  } else if (root.kind === 'shell' && root.location === L.CENTER_TORSO) {
    // A single row above a sloping apron has no side wall to trim.
    // Preserve the top, both ends and the unmodified upper chamfers.
    if (
      width <= height ||
      !wells.every(({ at: [, z], radius }) => Math.abs(z) < radius / 4)
    )
      return;
    const armor = Math.max(...edge.map(([, z]) => z));
    const stock = Math.min(...wells.map(({ at: [, z], radius }) => z - radius));
    if (!(bottom < armor && armor < stock)) return;
    fitted = outline.map(([x, z]) => [x, Math.max(z, (armor + stock) / 2)]);
  } else return;
  const rim = fitted.map(([x, z]) => [x * c - z * s, x * s + z * c] as const);
  const bounds = podBounds(rim);
  const insert = {
    ...face,
    outline: rim,
    width: bounds.width,
    height: bounds.height,
  };
  if (isPodProfile(insert)) return insert;
}
