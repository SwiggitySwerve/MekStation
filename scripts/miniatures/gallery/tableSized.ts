/**
 * The artist's own cut-out gun is one allowed shape of its weapon: it is
 * scaled to the table about its seat, like every other gun.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { transformByFrame } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { isLauncherStyle } from '@/components/gameplay/miniatureAssets/weapons/layout';
import {
  artistReach,
  gunExtents,
  gunFactors,
  gunReach,
  isPortFace,
  type IGunSizing,
} from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  applyFrame,
  invertFrame,
  type FrameVec3,
} from '@/components/gameplay/miniatureHierarchy/frames';

import type { IMeasuredMouth } from './stockPieces';

interface ISized {
  readonly surfaces: readonly IMiniatureSurface[];
  readonly mouths?: readonly IMeasuredMouth[];
  /** The piece stands on a deck: its underside is its mounting face. */
  readonly standing?: true;
  /** A shut disc with no bore. */
  readonly closedPod?: true;
}

/** Scale a piece to the table box along the seat axes. Across the bore it
 * takes one factor, so round bores stay round: its width times height is the
 * table's. Where the artist's muzzle plane or a twin's holds, it ends there
 * instead of at the table length, like our module there. On a face of ports it keeps its
 * own depth. A closed pod is a flush disc: its depth grows with its width. A
 * launcher with measured mouths is scaled until its tubes are the table size,
 * because its casing is the bay. A standing piece stays on its underside,
 * another one on its middle height. */
export function tableSized(
  piece: ISized,
  seat: ISeatHardpoint,
  style: ModuleStyle,
  level: MountLevel,
  sizing: IGunSizing,
): ISized {
  const frame = { ...seat.anchor.rest, scale: 1 };
  const inverse = invertFrame(frame);
  const local = transformByFrame(piece.surfaces, inverse);
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const { positions } of local)
    positions.forEach((value, i) => {
      lo[i % 3] = Math.min(lo[i % 3], value);
      hi[i % 3] = Math.max(hi[i % 3], value);
    });
  const center = [
    (lo[0] + hi[0]) / 2,
    0,
    piece.standing ? lo[2] : (lo[2] + hi[2]) / 2,
  ];
  const box = gunExtents(style, level, sizing);
  const ownDepth = seat.barrelFit && isPortFace(seat.barrelFit);
  // A face of ports and a disc have a depth of their own, no gun's length.
  const reach =
    ownDepth || piece.closedPod
      ? artistReach(seat, style)
      : gunReach(seat, style, sizing);
  const across = Math.sqrt(
    (box.width / (hi[0] - lo[0])) * (box.height / (hi[2] - lo[2])),
  );
  let k = [
    across,
    // The seat is the fixed point along the bore, so this keeps the muzzle.
    reach && hi[1] > 0
      ? reach / hi[1]
      : ownDepth
        ? 1
        : piece.closedPod
          ? across
          : box.length / (hi[1] - lo[1]),
    across,
  ];
  if (isLauncherStyle(style) && piece.mouths?.length) {
    const mean =
      piece.mouths.reduce((sum, m) => sum + m.radius, 0) / piece.mouths.length;
    const factor = gunFactors(style, sizing).mouth! / (2 * mean);
    k = [factor, factor, factor];
  }
  const scaled = (p: readonly number[]) =>
    p.map((v, i) => center[i] + (v - center[i]) * k[i]) as unknown as FrameVec3;
  const surfaces = transformByFrame(
    local.map((surface) => {
      const positions = new Float32Array(surface.positions.length);
      const normals = new Float32Array(surface.normals.length);
      for (let i = 0; i < positions.length; i += 3) {
        positions.set(scaled([...surface.positions.subarray(i, i + 3)]), i);
        const n = [0, 1, 2].map((a) => surface.normals[i + a] / k[a]);
        const length = Math.hypot(...n) || 1;
        normals.set(
          n.map((v) => v / length),
          i,
        );
      }
      return { ...surface, positions, normals };
    }),
    frame,
  );
  const mouths = piece.mouths?.map(({ origin, direction, radius }) => {
    const at = applyFrame(frame, scaled(applyFrame(inverse, origin)));
    const tip = applyFrame(inverse, [
      origin[0] + direction[0],
      origin[1] + direction[1],
      origin[2] + direction[2],
    ]);
    const base = applyFrame(inverse, origin);
    const along = [0, 1, 2].map((a) => (tip[a] - base[a]) * k[a]);
    const end = applyFrame(frame, [
      scaled(base)[0] + along[0],
      scaled(base)[1] + along[1],
      scaled(base)[2] + along[2],
    ]);
    const way = [0, 1, 2].map((a) => end[a] - at[a]);
    const length = Math.hypot(...way) || 1;
    return {
      origin: at,
      direction: way.map((v) => v / length) as unknown as FrameVec3,
      radius: radius * Math.sqrt(k[0] * k[2]),
    };
  });
  return { surfaces, ...(mouths ? { mouths } : {}) };
}
