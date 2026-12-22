/**
 * Cut only a sealed emitter above its housing. The sword and palm overlap
 * a box around the shaft, but are separate beyond the chosen collar plane.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { merge } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IBarrelAxis } from './barrelAxis';
import type { IRemoval, IStripResult } from './types';

import { connectedVertices } from '../articulation';
import { boreProbe, coversCircle, section, type Face } from './barrelSections';
import { stripMesh, StripEdits, type IStripMesh } from './stripMesh';
import { countOpenSeams } from './verifySeams';

function triangles(mesh: IStripMesh) {
  const { positions, indices } = mesh;
  const points = Array.from({ length: positions.length / 3 }, (_, i) =>
    new Vector3().fromArray(positions, i * 3),
  );
  const faces = mesh.shells[0].triangles.map(
    (t): Face => [
      points[indices[3 * t]],
      points[indices[3 * t + 1]],
      points[indices[3 * t + 2]],
    ],
  );
  return { points, faces };
}

/** Both sides of the wider armor must present one shoulder behind a
 * solid tip. The fist below the left tube starts ahead of that shoulder. */
function exposure(
  probe: ReturnType<typeof boreProbe>,
  width: number,
  left: boolean,
) {
  const side = (k: number) => (left ? probe(k, 0) : probe(0, k));
  const shoulders = [-0.75, -0.65, 0.65, 0.75].map(side);
  const back = Math.min(...shoulders);
  const lip = left ? probe(0, -0.65) : back;
  if (
    !(
      back > 3 * width &&
      back < 4 * width &&
      Math.max(...shoulders) - back < 0.035 * width &&
      lip <= back &&
      lip > back - 0.6 * width &&
      Math.abs(probe(0, 0)) < 0.01 * width &&
      [side(0.25), side(-0.25)].every((d) => Math.abs(d) < 0.02 * width)
    )
  )
    return;
  // Preserve a narrow ring in front of the first solid contact.
  return lip - 0.1 * width;
}

export function trimBladeEmitter(
  surfaces: IStripResult['surfaces'],
  axis: IBarrelAxis,
  location: L.LEFT_ARM | L.RIGHT_ARM,
): { body: IStripResult['surfaces']; removal: IRemoval } | undefined {
  const mesh = stripMesh(surfaces, G.Upper);
  if (mesh.shells.length !== 1) return;
  const { points, faces } = triangles(mesh);
  const { frame, width, height } = axis;
  const forward = new Vector3(...frame.forward),
    up = new Vector3(...frame.up);
  const tip = new Vector3(...frame.origin),
    right = forward.clone().cross(up);
  const shaft = { forward, right, up, width, height };
  const left = location === L.LEFT_ARM;
  const reach = exposure(boreProbe(faces, shaft, tip), width, left);
  if (!reach) return;
  const center = applyFrame(frame, [0, -reach, 0]);
  const depth = forward.dot(tip) - reach;
  const ahead = (i: number) => forward.dot(points[i]) > depth;
  const root = connectedVertices(points.length, mesh.indices, ahead);
  const tips = new Set<number>();
  for (const [i, p] of points.entries()) {
    if (
      Math.abs(forward.dot(p) - tip.dot(forward)) < 0.01 * width &&
      p.distanceTo(tip) < 0.48 * width
    )
      tips.add(root(i));
  }
  if (tips.size !== 1) return;
  const selected: number[] = [];
  const { indices } = mesh;
  for (let i = 0; i < indices.length; i += 3) {
    let touches = false;
    for (let j = 0; j < 3; j++) {
      const v = indices[i + j];
      if (!ahead(v) || !tips.has(root(v))) continue;
      const d = points[v].clone().sub(tip);
      if (
        d.dot(forward) > 0.01 * width ||
        Math.hypot(d.dot(right) / width, d.dot(up) / height) > 0.57
      )
        return;
      touches = true;
    }
    if (touches) selected.push(i / 3);
  }
  const contour: [number, number][] = [];
  const ring = section(
    selected.map((t) => faces[t]),
    forward,
    depth,
    right,
    up,
    contour,
  );
  if (
    !ring ||
    Math.abs(ring.width - width) > 0.06 * width ||
    Math.abs(ring.height - height) > 0.06 * height ||
    Math.hypot(ring.x - right.dot(tip), ring.z - up.dot(tip)) > 0.04 * width ||
    contour.some(
      ([x, z]) =>
        Math.abs(
          Math.hypot((x - ring.x) / width, (z - ring.z) / height) - 0.5,
        ) > 0.085,
    ) ||
    !coversCircle(
      contour.map(([x, z]) => Math.atan2(z - ring.z, x - ring.x)),
      Math.PI / 2,
    )
  )
    return;
  const edits = new StripEdits(mesh);
  if (!edits.remove(selected)) return;
  const { lo, hi } = mesh.shells[0];
  const cut: ISectionCut = {
    section: left ? S.LEFT_FOREARM : S.RIGHT_FOREARM,
    group: G.Upper,
    mode: SectionCutMode.CLIP_AND_CAP,
    plane: { point: center, normal: frame.forward },
    clipBounds: true,
    bounds: { lo, hi },
  };
  const clipped = segmentBodySurfaces(
    edits.removed(surfaces),
    [cut.section],
    [cut],
  );
  if (!clipped.capTriangles || !clipped.removedTriangles) return;
  const body = merge([...edits.apply(surfaces), ...clipped.surfaces]);
  const bare = stripMesh(body, G.Upper);
  if (bare.shells.length !== 1 || countOpenSeams(surfaces, body, [cut])) return;
  const contact = boreProbe(triangles(bare).faces, shaft, tip);
  if (
    [
      contact(0, 0),
      contact(0.25, 0),
      contact(-0.25, 0),
      contact(0, 0.25),
      contact(0, -0.25),
    ].some((d) => Math.abs(d - reach) > width * 0.001)
  )
    return;
  // There is a measured shaft, but no open bore at the cast end. Keep
  // its direction as supporting evidence for an estimated preview only.
  const removal: IRemoval = {
    location,
    rear: false,
    kind: 'trim',
    width,
    height,
    center,
    reach,
    supportAxis: { ...axis, reach },
    removedTriangles: selected.length,
    capTriangles: clipped.capTriangles,
  };
  return { body, removal };
}
