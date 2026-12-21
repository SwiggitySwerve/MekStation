/**
 * A shared arm casing can keep two muzzles connected until the very last
 * part of the barrel. Preserve the whole casing behind the shorter bore.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IStripMesh, StripEdits } from './stripMesh';
import type { IRemoval } from './types';

import { trimProtrusion } from '../mounts/trim';
import { isTrimError } from '../mounts/trimTypes';
import { barrelAxis } from './barrelAxis';
import {
  clearTrimBox,
  frontFace,
  sliceHardware,
  supported,
  type ISlicePiece,
} from './stripCandidates';

/** Look for a large lower bore and smaller upper bore beyond the same
 * armor. Reject additional pieces, merged openings and overlying trim. */
function pair(mesh: IStripMesh, depth: number, side: number, height: number) {
  const eligible = new Uint8Array(mesh.shells.length).fill(1);
  const layer = sliceHardware(mesh, depth, 1, eligible);
  const tips = layer.filter(
    (p) => (side * (p.hi[0] + p.lo[0])) / 2 > height * 0.24,
  );
  if (
    tips.length !== 2 ||
    tips.some((p) => p.protected || p.crossings < 6 || !clearTrimBox(p, layer))
  )
    return;
  const [large, small] = tips.sort((a, b) => a.lo[2] - b.lo[2]);
  const width = large.hi[2] - large.lo[2];
  const narrow = small.hi[2] - small.lo[2];
  if (
    large.shell !== small.shell ||
    width < 0.05 * height ||
    width > 0.1 * height ||
    narrow < 0.35 * width ||
    narrow > 0.6 * width ||
    small.lo[2] < large.hi[2] ||
    small.lo[2] - large.hi[2] > 0.1 * width ||
    small.hi[1] >= large.hi[1] ||
    Math.abs(small.hi[0] + small.lo[0] - large.hi[0] - large.lo[0]) >
      0.2 * width
  )
    return;
  return { large, small };
}

function cut(
  mesh: IStripMesh,
  edits: StripEdits,
  piece: ISlicePiece,
  location: L,
  height: number,
): IRemoval | undefined {
  const c = supported(mesh, { ...piece, kind: 'trim' }, 1, height, true);
  if (!c) return;
  const axis = barrelAxis(mesh, c, 1);
  const { center, width, height: h, reach, lo, hi, shell } = c;
  if (
    !axis ||
    Math.abs(axis.width - axis.height) > 0.05 * width ||
    Math.abs(axis.width - width) > 0.08 * width ||
    Math.abs(axis.height - h) > 0.08 * h ||
    axis.reach < 0.9 * width ||
    axis.reach > 1.5 * width
  )
    return;
  const hit = frontFace(mesh, undefined, center[0], center[2], 1);
  if (
    hit.shell !== shell ||
    hit.depth <= center[1] ||
    hit.depth > hi[1] - 0.1 * width
  )
    return;
  const box = new Box3(new Vector3(...lo), new Vector3(...hi)).expandByScalar(
    height * 0.0001,
  );
  try {
    const trim = trimProtrusion(mesh, {
      shell,
      plane: { point: center, normal: [0, 1, 0] },
      box: { lo: box.min.toArray(), hi: box.max.toArray() },
    });
    if (
      trim.caps.length !== 1 ||
      trim.caps[0].loops !== 1 ||
      trim.pieces.filter((p) => p.removed).length !== 1 ||
      [...trim.removed, ...trim.clipped].some(
        (f) => mesh.materialByTriangle[f] !== M.Weapon,
      ) ||
      !edits.trim(trim)
    )
      return;
    return {
      location,
      rear: false,
      kind: 'trim',
      center,
      width,
      height: h,
      reach,
      axis,
      capTriangles: trim.capTriangles,
      removedTriangles: trim.clipped.length + trim.removed.length,
    };
  } catch (error) {
    if (!isTrimError(error)) throw error;
  }
}

export function stackedArmBarrels(
  mesh: IStripMesh,
  edits: StripEdits,
  location: L,
  height: number,
): IRemoval[] | undefined {
  const side = location === L.LEFT_ARM ? -1 : 1;
  let end = -Infinity;
  for (let i = 0; i < mesh.positions.length; i += 3)
    if (side * mesh.positions[i] > 0.24 * height)
      end = Math.max(end, mesh.positions[i + 1]);
  if (end < height * 0.15) return;
  const exposed = pair(mesh, end - 0.08 * height, side, height);
  if (!exposed) return;
  const { lo, hi, shell } = exposed.small;
  const width = hi[0] - lo[0];
  const floor = frontFace(
    mesh,
    undefined,
    (lo[0] + hi[0]) / 2,
    (lo[2] + hi[2]) / 2,
    1,
  );
  if (
    floor.shell !== shell ||
    hi[1] - floor.depth < width * 0.8 ||
    hi[1] - floor.depth > width * 1.2
  )
    return;
  // Both bores must still be separate one collar thickness behind the
  // short bore's floor. The single-loop cap rejects a cut through a well.
  const collar = pair(mesh, floor.depth - 0.05 * width, side, height);
  if (
    !collar ||
    collar.large.hi[1] !== exposed.large.hi[1] ||
    collar.small.hi[1] !== hi[1]
  )
    return;
  const large = cut(mesh, edits, collar.large, location, height);
  const small = large && cut(mesh, edits, collar.small, location, height);
  if (
    large?.axis &&
    small?.axis &&
    new Vector3(...large.axis.frame.forward).distanceTo(
      new Vector3(...small.axis.frame.forward),
    ) < 0.03
  )
    return [large, small];
}
