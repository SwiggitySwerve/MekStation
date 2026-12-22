/**
 * A thin surround can be part of a painted torso. Leave the panel intact
 * and record its capped wells. The detailed lip can be reused only after
 * its size, position and bore pattern are confirmed on the other mesh.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Line3, Vector3 } from 'three';

import {
  applyFrame,
  invertFrame,
  type FrameVec3,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { rimClearance } from '@/components/gameplay/miniatureHierarchy/podProfile';

import type {
  IWellGraph,
  IWellPlane,
  IWellPatch,
  IWell,
} from './stripWellsPatch';
import type { IRemoval } from './types';

import { weldedOutline, type ILauncherOutline } from './launcherOutline';
import { distance } from './seats';

interface ILedge {
  readonly face: ILauncherOutline;
  readonly rise: number;
}

export interface ICappedRack {
  readonly forward: FrameVec3;
  readonly holes: readonly {
    readonly mouth: FrameVec3;
    readonly rim: readonly FrameVec3[];
    readonly depth: number;
    readonly radius: number;
  }[];
  readonly ledge?: ILedge;
}

export function observeCappedRack(
  data: IWellGraph,
  plane: IWellPlane,
  wells: readonly IWell[],
  closed: IWellPatch,
  rim: readonly number[] | undefined,
  support: ReadonlySet<number>,
): IWellPatch | undefined {
  const { points, mesh } = data;
  const { normal, d } = plane;
  const holes = wells.map((w) => ({
    mouth: w.mouth.toArray(),
    rim: w.rim.map((v) => points[v].toArray()),
    depth: w.depth,
    radius: Math.sqrt(w.area / Math.PI),
  }));
  const evidence = { forward: normal.toArray(), holes };
  // Decimation can fuse the rim to the bore mouths. These mouths can
  // corroborate another mesh, but cannot define a plate by themselves.
  if (!rim) return { ...closed, cappedRack: evidence };
  const depth = Math.min(...holes.map((w) => w.depth));

  let rise = 0;
  const segments = rim.map(
    (v, i) => new Line3(points[v], points[rim[(i + 1) % rim.length]]),
  );
  const closest = new Vector3();
  for (const f of support) {
    const corners = [0, 1, 2].map((j) => points[mesh.indices[3 * f + j]]);
    const apex = corners.find((p) => normal.dot(p) > d + 0.005 * depth);
    if (!apex) return;
    const height = normal.dot(apex) - d;
    const foot = apex.clone().addScaledVector(normal, -height);
    if (
      height > depth * 0.6 ||
      !segments.some(
        (edge) =>
          edge.closestPointToPoint(foot, true, closest).distanceTo(foot) <
          depth * 0.005,
      )
    )
      return;
    rise = Math.max(rise, height);
  }
  if (!rise) return;
  const pivot = new Vector3(...closed.center);
  pivot.addScaledVector(normal, d - normal.dot(pivot));
  const face = weldedOutline(
    points,
    rim,
    wells.map((w) => w.rim),
    pivot,
    normal,
    Math.max(closed.width, closed.height),
  );
  if (!face?.wells) return;
  return { ...closed, cappedRack: { ...evidence, ledge: { face, rise } } };
}

function agreesWithPlate(
  low: ICappedRack,
  high: ICappedRack,
  { face, rise }: ILedge,
) {
  const { width, height, frame, outline, wells } = face;
  const local = invertFrame(frame);
  const tolerance = Math.min(width, height) * 0.001;
  if (
    !wells ||
    wells.length !== 4 ||
    high.holes.length !== 4 ||
    low.holes.length !== 4 ||
    distance(low.forward, frame.forward) > 0.001 ||
    distance(high.forward, frame.forward) > 0.001
  )
    return false;
  const reference = Math.min(...high.holes.map((w) => w.depth));
  const corners = new Set<number>();
  let crest = false;
  const matched = new Set<number>();
  for (const hole of low.holes) {
    if (Math.abs(hole.depth - reference) > reference * 0.02) return false;
    const loop = hole.rim.map((p) => applyFrame(local, p));
    const indices = wells.flatMap(({ x, z, radius }, i) => {
      const center = applyFrame(frame, [x, 0, z]);
      return distance(center, hole.mouth) < radius * 0.25 &&
        Math.abs(radius - hole.radius) < Math.max(radius, hole.radius) * 0.25 &&
        rimClearance(
          loop.map(([u, , v]) => [u, v]),
          x,
          z,
        ) >
          radius * 0.4
        ? [i]
        : [];
    });
    if (indices.length !== 1 || matched.has(indices[0])) return false;
    matched.add(indices[0]);
    for (const [x, y, z] of loop) {
      if (y < -tolerance || y > rise + tolerance) return false;
      const i = outline.findIndex(
        ([u, v]) => Math.hypot(x - u, z - v) < tolerance,
      );
      if (i < 0) {
        if (!rimClearance(outline, x, z)) return false;
        continue;
      }
      corners.add(i);
      if (Math.abs(y - rise) < tolerance) crest = true;
    }
  }
  if (low.ledge) {
    const other = low.ledge.face;
    return (
      Math.abs(rise - low.ledge.rise) < tolerance &&
      distance(other.frame.origin, frame.origin) < tolerance &&
      Math.abs(other.width - width) < tolerance &&
      Math.abs(other.height - height) < tolerance &&
      other.outline.length === outline.length &&
      outline.every(([x, z]) =>
        other.outline.some(
          ([u, v]) =>
            distance(
              applyFrame(frame, [x, 0, z]),
              applyFrame(other.frame, [u, 0, v]),
            ) < tolerance,
        ),
      )
    );
  }
  // Without a complete low-detail rim, require at least three surviving
  // corners spanning both axes, including the original raised edge.
  if (corners.size < 3 || !crest) return false;
  return [width, height].every((span, axis) => {
    const values = Array.from(corners, (i) => outline[i][axis]);
    return Math.max(...values) - Math.min(...values) > span * 0.75;
  });
}

export function pairedCappedRack(
  board: IRemoval,
  studio: IRemoval,
): { board: IRemoval; studio: IRemoval } | undefined {
  const low = board.cappedRack,
    high = studio.cappedRack;
  if (
    !low ||
    !high?.ledge ||
    board.kind !== 'wells' ||
    studio.kind !== 'wells' ||
    board.openings !== 4 ||
    studio.openings !== 4 ||
    board.location !== studio.location ||
    board.rear !== studio.rear ||
    board.face ||
    studio.face
  )
    return;
  const { face, rise } = high.ledge;
  const span = Math.min(studio.width, studio.height);
  if (
    Math.abs(board.width - studio.width) > span * 0.02 ||
    Math.abs(board.height - studio.height) > span * 0.02 ||
    distance(board.center, studio.center) > span * 0.05 ||
    !agreesWithPlate(low, high, high.ledge)
  )
    return;
  const origin = applyFrame(face.frame, [0, rise, 0]);
  const fit = {
    face: { ...face, frame: { ...face.frame, origin } },
    reach: rise,
  };
  return { board: { ...board, ...fit }, studio: { ...studio, ...fit } };
}
