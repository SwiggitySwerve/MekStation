/**
 * Two printed lenses can occupy the same arm as one stock laser.
 * Replace only the removable insert in the review copy, preserving the
 * observed lens count and the unresolved stock warning.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import {
  applyFrame,
  type FrameVec3,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointFacing,
  HEEL_INSET,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IGalleryPrint } from './selection';
import type { IStripResult } from './types';

import { trimProtrusion } from '../mounts/trim';
import { isTrimError } from '../mounts/trimTypes';
import { barrelFaces, roundRing, type IBarrelAxis } from './barrelAxis';
import {
  frontFace,
  removalShortfall,
  sliceHardware,
  supported,
} from './stripCandidates';
import { galleryBounds, StripEdits, stripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';

export interface IArmOptic extends IBarrelAxis {
  readonly location: L;
  /** Both resolutions use the line between the detailed print's apices. */
  readonly studioTips: readonly [FrameVec3, FrameVec3];
}

type Level = IGalleryPrint['studio'];

interface IOpticPreview {
  readonly optic: IArmOptic;
  readonly studio: Level;
  readonly board: Level;
}

/** A pod has a single connection behind its face. The raised insert and
 * the wider brow above it must separate on a common transverse plane. */
function insert({ surfaces }: IStripResult, arm: L) {
  const { upper, height } = galleryBounds(surfaces);
  const mesh = stripMesh(surfaces, G.Upper);
  const outward = arm === L.LEFT_ARM ? -upper.lo[0] : upper.hi[0];
  const pods = mesh.shells.filter(
    (s) =>
      (arm === L.LEFT_ARM ? -s.hi[0] : s.lo[0]) > outward / 2 &&
      s.triangles.some((t) => mesh.materialByTriangle[t] === M.Armor) &&
      s.triangles.some((t) => mesh.materialByTriangle[t] === M.Weapon) &&
      !s.triangles.some((t) => mesh.protectedFaces.has(t)),
  );
  if (pods.length !== 1) return;
  const [pod] = pods;
  const peers = new ShellContacts(mesh).neighbors(pod.id);
  // Use the gallery sweep's grid, one full step behind the leading lens.
  const pitch = height / 80;
  const depth = (Math.floor(pod.hi[1] / pitch) - 1 + 0.01) * pitch;
  if (depth <= 0 || peers.length !== 1 || mesh.shells[peers[0]].hi[1] >= depth)
    return;
  const eligible = new Uint8Array(mesh.shells.length);
  eligible[pod.id] = 1;
  const layer = sliceHardware(mesh, depth, 1, eligible);
  if (layer.length !== 2) return;
  const [plate, brow] = layer.sort((a, b) => b.hi[1] - a.hi[1]);
  const part = supported(mesh, { ...plate, kind: 'trim' }, 1, height);
  if (!part || plate.protected || plate.crossings < 6) return;
  const { width, height: span, center, lo, hi } = part;
  if (
    hi[1] !== pod.hi[1] ||
    width < height * 0.02 ||
    width > height * 0.06 ||
    span < 2 * width ||
    span > 2.7 * width ||
    part.reach < width * 0.35 ||
    part.reach > width * 0.7 ||
    brow.lo[0] >= lo[0] ||
    brow.hi[0] <= hi[0] ||
    brow.lo[2] <= center[2] ||
    brow.hi[2] <= hi[2] ||
    Math.abs(hi[0] - lo[0] - width) > width * 0.05
  )
    return;
  const points = [...new Set(barrelFaces(mesh, part, 1).flat())].filter(
    (p) => p.y > depth,
  );
  return { mesh, part, points, height };
}

type Insert = NonNullable<ReturnType<typeof insert>>;

/** The two apices define pitch only when each carries a complete,
 * concentric ring perpendicular to that direction. The reduced print
 * must retain opposite samples of each ring in the same world plane. */
function corroborated(
  a: Insert,
  b: Insert,
  tip: Vector3,
  up: Vector3,
  forward: Vector3,
) {
  const w = a.part.width;
  for (const { mesh, part } of [a, b]) {
    const hit = frontFace(mesh, undefined, tip.x, tip.z, 1);
    if (hit.shell !== part.shell || Math.abs(hit.depth - tip.y) > w * 0.1)
      return false;
  }
  const local = (p: Vector3) => {
    const d = p.clone().sub(tip);
    return new Vector3(d.x, d.dot(forward), d.dot(up));
  };
  const vertices = a.points
    .filter((p) => p !== tip)
    .map(local)
    .filter((p) => Math.hypot(p.x, p.z) < w * 0.25);
  const depth = vertices.reduce((d, p) => Math.max(d, p.y), -Infinity);
  if (depth > -w * 0.01 || depth < -w * 0.08) return false;
  const ring = roundRing(
    vertices.filter((p) => Math.abs(p.y - depth) < w * 0.001),
    Math.PI / 3,
  );
  if (
    !ring ||
    Math.hypot(ring.x, ring.z) > w * 0.005 ||
    ring.radius < w * 0.1 ||
    ring.radius > w * 0.2
  )
    return false;
  const kept = b.points
    .map(local)
    .filter(
      (p) =>
        Math.abs(p.y - depth) < w * 0.005 &&
        Math.abs(ring.distance(p) - ring.radius) < w * 0.005,
    );
  return kept.some((p) =>
    kept.some((q) => p.distanceTo(q) > ring.radius * 1.85),
  );
}

function observe(a: Insert, b: Insert, location: L): IArmOptic | undefined {
  const { center, width, height } = a.part;
  if (
    Math.abs(width - b.part.width) > width * 0.05 ||
    Math.abs(height - b.part.height) > width * 0.05 ||
    center.some((n, i) => Math.abs(n - b.part.center[i]) > width * 0.02)
  )
    return;
  const [high, low] = [1, -1].map(
    (sign) =>
      a.points
        .filter((p) => sign * (p.z - center[2]) > width / 4)
        .sort((p, q) => q.y - p.y)[0],
  );
  if (
    !high ||
    !low ||
    Math.abs(high.x - low.x) > width * 0.001 ||
    Math.abs(high.x - center[0]) > width * 0.02 ||
    Math.abs(high.distanceTo(low) - width) > width * 0.05
  )
    return;
  const up = high.clone().sub(low).setX(0).normalize();
  const forward = up.clone().cross(new Vector3(1, 0, 0));
  if (
    forward.y < 0.95 ||
    ![high, low].every((tip) => corroborated(a, b, tip, up, forward))
  )
    return;
  const mid = high.clone().lerp(low, 0.5);
  // A square inscribed in the narrow face leaves room for its chamfers.
  const size = Math.min(width, b.part.width) * Math.SQRT1_2;
  return {
    location,
    studioTips: [high.toArray(), low.toArray()],
    frame: {
      origin: mid.toArray(),
      forward: forward.toArray(),
      up: up.toArray(),
      scale: 1,
    },
    width: size,
    height: size,
    reach: (mid.y - center[1]) / forward.y,
  };
}

function preview(
  level: Level,
  { mesh, part, height }: Insert,
  optic: IArmOptic,
): Level | undefined {
  const { lo, hi, center, shell } = part;
  const box = new Box3(new Vector3(...lo), new Vector3(...hi)).expandByScalar(
    height * 0.0001,
  );
  try {
    const cut = trimProtrusion(mesh, {
      shell,
      plane: { point: center, normal: [0, 1, 0] },
      box: { lo: box.min.toArray(), hi: box.max.toArray() },
    });
    const edits = new StripEdits(mesh);
    if (
      cut.caps.length !== 1 ||
      cut.caps[0].loops !== 1 ||
      cut.pieces.filter((p) => p.removed).length !== 1 ||
      [...cut.removed, ...cut.clipped].some(
        (t) => mesh.materialByTriangle[t] !== M.Weapon,
      ) ||
      !edits.trim(cut)
    )
      return;
    const { strip } = level;
    const surfaces = edits.apply(strip.surfaces);
    const capped = stripMesh(surfaces, G.Upper);
    const [x, y, z] = applyFrame(optic.frame, [0, -optic.reach, 0]);
    const hit = frontFace(capped, undefined, x, z, 1);
    if (
      hit.triangle === undefined ||
      capped.materialByTriangle[hit.triangle] !== M.Frame ||
      Math.abs(hit.depth - y) > part.width * 0.001
    )
      return;
    const warnings = [
      ...strip.warnings,
      `source-arm-optics:${optic.location}:2/1`,
    ];
    return { ...level, strip: { ...strip, surfaces, warnings } };
  } catch (error) {
    if (!isTrimError(error)) throw error;
  }
}

/** Never feed this visualization into removal matching or print scoring. */
export function pairedArmOptics({
  asset,
  score,
  geometry,
  stockId,
  stock,
  studio,
  board,
}: IGalleryPrint): IOpticPreview | undefined {
  if (
    asset.designId ||
    score.identified ||
    geometry.rigid ||
    score.paired + 1 !== score.requested
  )
    return;
  const status = stock.find((r) => r.id === stockId)?.status;
  if (!status || status.issues) return;
  const arms = [L.LEFT_ARM, L.RIGHT_ARM].filter((arm) => {
    const weapons = status.weapons.filter((w) => w.location === arm);
    const warning = removalShortfall({ location: arm, rear: false }, 0, 1);
    return (
      weapons.length === 1 &&
      weapons[0].style === 'laser.s1' &&
      !weapons[0].isRearMounted &&
      [studio, board].every(
        ({ strip }) =>
          strip.warnings.includes(warning) &&
          !strip.removals.some((r) => r.location === arm),
      )
    );
  });
  if (arms.length !== 1) return;
  const [arm] = arms;
  const a = insert(studio.strip, arm);
  const b = a && insert(board.strip, arm);
  if (!a || !b) return;
  const optic = observe(a, b, arm);
  if (!optic) return;
  const high = preview(studio, a, optic);
  const low = high && preview(board, b, optic);
  if (high && low) return { optic, studio: high, board: low };
}

export function placeArmOptic(
  seats: readonly ISeatHardpoint[],
  optic?: IArmOptic,
): readonly ISeatHardpoint[] {
  if (!optic) return seats;
  return seats.map((seat) => {
    if (
      seat.group !== G.Upper ||
      seat.location !== optic.location ||
      seat.facing !== HardpointFacing.FRONT ||
      seat.barrelFit ||
      seat.podFace
    )
      return seat;
    const scale = seat.anchor.rest.scale;
    const origin = applyFrame(optic.frame, [
      0,
      -optic.reach - HEEL_INSET * scale,
      0,
    ]);
    return {
      ...seat,
      anchor: { ...seat.anchor, rest: { ...optic.frame, origin, scale } },
      barrelFit: {
        width: optic.width / scale,
        height: optic.height / scale,
        front: HEEL_INSET + optic.reach / scale,
        estimated: true,
      },
    };
  });
}
