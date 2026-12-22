/**
 * Shape a single gallery gun in its own module coordinates. The caller
 * applies the artist's seat frame after sculpting.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IBarrelFit } from '../miniatureHierarchy/hardpoints';
import type { Sculpt } from '../miniatureWorkshop/sculpture/sculpt';
import type { MechPartGroup } from '../tabletop/mechKitParts';
import type { IMiniatureSurface } from './format';

import { HEEL_INSET } from '../miniatureHierarchy/hardpoints';
import { groupBounds } from './surfaces';
import { sculptModule, type ModuleStyle } from './weapons';

/** The stock envelope is immutable. Only the module being drawn may
 * need a narrower housing or a little more reach inside a deep recess. */
export function fittedBarrelSize(
  fit: IBarrelFit,
  style: ModuleStyle,
): Pick<IBarrelFit, 'width' | 'height' | 'front'> {
  const scale =
    fit.housingStyles && !fit.housingStyles.includes(style)
      ? 1
      : (fit.housingScale ?? 1);
  return {
    width: fit.width * scale,
    height: fit.height * scale,
    front: fit.rim?.styles.includes(style) ? fit.rim.front : fit.front,
  };
}

export function isBellNozzle(style: ModuleStyle): boolean {
  return (
    style === 'flamer.s1' ||
    style === 'flamer.er.s1' ||
    style === 'flamer.heavy.s2'
  );
}

export function sculptFittedBarrel(
  f: Sculpt,
  style: ModuleStyle,
  fit: IBarrelFit,
  mesh: readonly IMiniatureSurface[],
  group: MechPartGroup,
): void {
  const { lo, hi } = groupBounds(mesh, group);
  const { width, height, front } = fittedBarrelSize(fit, style);
  const sx = width / (hi[0] - lo[0]),
    sy = front / hi[1],
    sz = height / (hi[2] - lo[2]);
  // A shallow bank of ports describes a detachable face, not the length
  // of a gun projecting from the backing underneath. Keep the breech at
  // the same heel and cap the replacement by the available cross-section.
  const plate =
    fit.sleeveWells !== undefined &&
    fit.front - HEEL_INSET < Math.min(fit.width, fit.height) / 2;
  // A shallow optical insert may be replaced by a projecting bell. Give
  // the bell up to one socket diameter of length, capped at its native
  // reach. Avoid branching on whether the tessellated rim fits exactly.
  if (plate || (isBellNozzle(style) && !fit.estimated)) {
    const span = Math.min(fit.width, fit.height);
    const reach = plate ? 1 : Math.max(sy, Math.min(1, span / hi[1]));
    const across = Math.min(reach, fit.width / (hi[0] - lo[0]));
    const vertical = Math.min(reach, fit.height / (hi[2] - lo[2]));
    const transverse = Math.min(across, vertical);
    // The heavy flamer's twin side tanks set its width independently
    // of the central bell. Preserve both dimensions when the socket is
    // deep enough, with the same continuous cap on each axis near a lip.
    const tanks = !plate && style === 'flamer.heavy.s2';
    const radiusX = (tanks ? across : transverse) * (width / fit.width);
    const radiusZ = (tanks ? vertical : transverse) * (height / fit.height);
    const length = plate ? transverse : reach;
    sculptModule(
      f.map('socket', ([x, y, z]) => [x * radiusX, y * length, z * radiusZ]),
      style,
      { recessedNozzle: true },
    );
    return;
  }
  // Widen only long guns, fading in beyond the plug. A flush lens
  // or a wide casing should keep its original proportions.
  const amount = Math.max(
    0,
    Math.min(1, fit.front / Math.max(fit.width, fit.height) - 1),
  );
  const radius = Math.min(hi[0], -lo[0], hi[2], -lo[2]);
  sculptModule(
    f.map('barrel', ([x, y, z]) => {
      // Grow concentric rings together inside the largest circle that fits
      // the original bounds. r -> r + k*r*(1-r) is strictly increasing
      // for 0 <= k < 1, so the bore, rim and bevel stay distinct.
      const shaft = Math.max(0, Math.min(1, (6 * y) / hi[1] - 1));
      const room = Math.max(0, 1 - Math.hypot(x, z) / radius);
      const gain = 1 + 0.8 * amount * shaft * room;
      return [x * sx * gain, y * sy, z * sz * gain];
    }),
    style,
    { recessedNozzle: true },
  );
}
