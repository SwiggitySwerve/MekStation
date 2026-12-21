/**
 * Separate a turned head from the backing plates, then put each torso
 * seam between the visor and the innermost gun on that side.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { signedDist } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  applyFrame,
  invertFrame,
  rotateDirection,
  type FrameVec3,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { planeFrame } from '@/components/gameplay/miniatureHierarchy/planarClip';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { galleryCutPlan } from './cuts';
import { distance } from './seats';
import { stripMesh } from './stripMesh';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

export const turnedSides = [
  [L.LEFT_TORSO, S.LEFT_TORSO, -1],
  [L.RIGHT_TORSO, S.RIGHT_TORSO, 1],
] as const;

export function turnedBayCuts(
  { surfaces }: IStripResult,
  roots: readonly IRemoval[],
  frame: IFrame,
  geometry: IGalleryGeometry,
): ReturnType<typeof galleryCutPlan> | undefined {
  const plan = galleryCutPlan(surfaces, geometry);
  const { refined } = plan;
  const check = createSectionGeometryCheck(surfaces);
  const inverse = invertFrame(frame);
  const local = (v: FrameVec3) => applyFrame(inverse, v);
  const eye: FrameVec3[] = [];
  for (const s of surfaces) {
    if (s.group !== G.Upper || s.material !== M.Eye) continue;
    for (let i = 0; i < s.positions.length; i += 3)
      eye.push(local([s.positions[i], s.positions[i + 1], s.positions[i + 2]]));
  }
  const head = refined.findIndex((c) => c.section === S.HEAD);
  const old = refined[head];
  if (
    !eye.length ||
    old?.mode !== Mode.CLIP_AND_CAP ||
    !old.clipBounds ||
    old.plane.normal[1] !== 1
  )
    return;
  const front = Math.min(...eye.map((p) => p[1]));
  const back = Math.max(
    ...roots.filter((r) => r.face).map((r) => local(r.center)[1]),
  );
  if (!Number.isFinite(back) || front <= back) return;
  refined[head] = {
    ...old,
    plane: {
      point: applyFrame(frame, [0, (front + back) / 2, 0]),
      normal: frame.forward,
    },
  };
  if (check(refined[head]).length) return;
  for (const [location, section, sign] of turnedSides) {
    const index = refined.findIndex((c) => c.section === section);
    const side = refined[index];
    const mounts = roots.filter((r) => r.location === location);
    const tray = mounts.find((r) => r.face);
    const guns = mounts.filter((r) => r.axis);
    if (
      !tray?.face?.wells ||
      !tray.reach ||
      guns.length !== 3 ||
      side?.mode !== Mode.CLIP_AND_CAP ||
      side.plane.normal[0] !== sign
    )
      return;
    const { face, reach } = tray;
    const mid = local(tray.center)[2];
    const holes = face.wells!.map((w) =>
      local(applyFrame(face.frame, [w.x, -reach, w.z])),
    );
    // Search a modest tilt only when an upright cut would take the eye or
    // leave a waist socket attached to the center. Endpoints come from real
    // surfaces at this resolution. Reject any seam with an open cascade.
    let chosen: ISectionCut | undefined;
    for (let step = 0; step <= 14 && !chosen; step++) {
      const slope = step * 0.03;
      const at = ([x, , z]: FrameVec3) => sign * x + slope * (mid - z);
      const min = Math.max(...eye.map(at));
      const max = Math.min(
        ...holes.map(at),
        ...guns.map((g) => at(local(g.center)) - 0.5 * g.axis!.width),
      );
      if (max <= min) continue;
      const normal = rotateDirection(
        frame,
        new Vector3(sign, 0, -slope).normalize().toArray(),
      );
      for (const t of [0.5, 0.25, 0.75, 0.1, 0.9]) {
        const point = applyFrame(frame, [
          sign * (min + t * (max - min)),
          0,
          mid,
        ]);
        const candidate: ISectionCut = {
          ...side,
          plane: { point, normal },
          bounds: undefined,
          clipBounds: undefined,
        };
        if (check(candidate).length) continue;
        const all = refined.map((c) => (c === side ? candidate : c));
        if (!closedCascade(surfaces, all, candidate, geometry.configuration))
          continue;
        chosen = candidate;
        break;
      }
    }
    if (!chosen) return;
    refined[index] = chosen;
  }
  return plan;
}

/** Estimate the core-facing wall of a launcher only after the intact seat
 * table is fitted. A tilted flank can clear every tube and still leave the
 * upper housing attached to the cheek. Bisect the cockpit and rack yaw above
 * the bottom lip, keeping the complete visor on the surviving side. */
export function registerTurnedBayRoof(
  surfaces: IStripResult['surfaces'],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
  configuration: IGalleryGeometry['configuration'],
  head: ISectionCut,
): readonly ISectionCut[] {
  const forward = head.plane.normal;
  if (!forward[0] || forward[1] <= 0) return cuts;
  for (const [location, section, sign] of turnedSides) {
    const walls = cuts.filter((c) => c.section === section);
    const wall = walls[0];
    if (
      walls.length !== 1 ||
      wall.mode !== Mode.CLIP_AND_CAP ||
      wall.bounds ||
      wall.plane.normal[2] >= -0.001
    )
      continue;
    const tray = paired.find((r) => r.location === location && r.face);
    if (
      !tray?.reach ||
      tray.rear ||
      tray.openings !== 6 ||
      tray.face?.wells?.length !== 6 ||
      distance(tray.face.frame.forward, forward) > 0.001
    )
      continue;
    const { face, reach } = tray;
    const rim = face.outline.map(([x, z]) =>
      applyFrame(face.frame, [x, -reach, z]),
    );
    const plane = planeFrame(wall.plane.point, wall.plane.normal);
    if (!rim.some((p) => signedDist(...p, plane) < 0)) continue;
    const normal = new Vector3(
      sign * (1 + forward[1]),
      -sign * forward[0],
      0,
    ).normalize();
    const mesh = stripMesh(surfaces, G.Upper);
    const cockpit = mesh.shells.find((s) =>
      s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
    );
    if (!cockpit) continue;
    let edge = -Infinity;
    const vertex = new Vector3();
    for (const t of cockpit.triangles)
      for (let i = 0; i < 3; i++) {
        const v = mesh.indices[t * 3 + i] * 3;
        edge = Math.max(edge, vertex.fromArray(mesh.positions, v).dot(normal));
      }
    edge += face.width / 100;
    if (rim.some((p) => vertex.fromArray(p).dot(normal) <= edge)) continue;
    const { lo, hi } = groupBounds(surfaces, G.Upper);
    const roof: ISectionCut = {
      ...wall,
      plane: {
        point: normal.clone().multiplyScalar(edge).toArray(),
        normal: normal.toArray(),
      },
      clipBounds: true,
      bounds: { lo: [lo[0], lo[1], tray.center[2] - face.height / 2], hi },
    };
    const trial = [...cuts, roof];
    if (
      !createSectionGeometryCheck(surfaces)(roof).length &&
      closedCascade(surfaces, trial, roof, configuration)
    )
      return trial;
  }
  return cuts;
}
