/**
 * A welded jump pose can put the edge of a tall antenna inside the arm
 * lane. Keep it on the torso before measuring elbow and wrist direction.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import type { IStripMesh } from './stripMesh';

import { jumpBase } from './jumpBase';

export function keepMastOnTorso(
  mesh: IStripMesh,
  arm: ISectionCut,
  neck: number,
  eye: FrameVec3,
  unit: number,
): ISectionCut {
  const sign = arm.plane.normal[0];
  const shoulder = sign * arm.plane.point[0];
  if (
    mesh.shells.length !== 1 ||
    !arm.bounds ||
    Math.abs(sign) !== 1 ||
    shoulder <= 0
  )
    return arm;
  const floor = arm.bounds.lo[2];
  const { positions: p, indices } = mesh;
  let edge = shoulder,
    tip = -Infinity,
    back = Infinity,
    front = -Infinity;
  let top = -Infinity,
    reach = shoulder;
  // Use whole triangle ranges. A long face crossing the apparent gap
  // makes the distinction unsafe even if no vertex lies in the gap.
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3,
      b = indices[i + 1] * 3,
      c = indices[i + 2] * 3;
    const outer = Math.max(sign * p[a], sign * p[b], sign * p[c]);
    if (outer <= shoulder) continue;
    const high = Math.max(p[a + 2], p[b + 2], p[c + 2]);
    if (high < floor) continue;
    const near = Math.max(p[a + 1], p[b + 1], p[c + 1]);
    if (high < neck - unit) {
      front = Math.max(front, near);
      back = Math.min(back, p[a + 1], p[b + 1], p[c + 1]);
      top = Math.max(top, high);
      reach = Math.max(reach, outer);
      continue;
    }
    // Require a clear gap at neck height and a narrow strip of armor
    // behind the visor, never a gun or a continuation of the shoulder.
    if (
      Math.min(p[a + 2], p[b + 2], p[c + 2]) <= neck + unit ||
      outer - shoulder > unit / 2 ||
      near >= eye[1] ||
      mesh.materialByTriangle[i / 3] !== M.Armor
    )
      return arm;
    edge = Math.max(edge, outer);
    tip = Math.max(tip, high);
  }
  // The remaining limb must reach past the visor and extend farther
  // forward than down. Limit the adjustment to the open display base.
  if (
    tip <= eye[2] ||
    reach <= edge + unit ||
    front <= eye[1] ||
    front - back <= top - floor ||
    !jumpBase(mesh)
  )
    return arm;
  return {
    ...arm,
    plane: {
      normal: arm.plane.normal,
      point: [sign * (edge + unit / 10), 0, 0],
    },
  };
}
