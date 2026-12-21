/**
 * Corroborate a matched pair of tilted five-tube chest plates after
 * simplification breaks the lip around individual board openings.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { isPodProfile } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import { printedInsert } from './printedInsert';
import { distance } from './seats';
import { stripMesh } from './stripMesh';

function confirmsPlate(
  high: IStripMesh,
  low: IStripMesh,
  studio: IRemoval,
  board: IRemoval,
) {
  const lip = studio.face;
  if (
    !lip?.wells ||
    lip.wells.length !== 5 ||
    lip.ramp ||
    lip.projected ||
    lip.wells.some((w) => w.extension) ||
    !isPodProfile(lip) ||
    lip.height <= lip.width ||
    lip.frame.forward[2] <= 0 ||
    lip.frame.forward[1] <= 0 ||
    Math.abs(lip.frame.forward[0]) > 0.001 ||
    board.face?.wells ||
    board.face?.ramp ||
    board.face?.projected ||
    board.openings !== studio.openings ||
    board.location !== studio.location ||
    board.rear ||
    studio.rear ||
    studio.kind !== 'shell' ||
    board.kind !== 'shell'
  )
    return false;

  // The converter normalizes each mesh independently. Correct only for
  // uniform scale about the model origin. Never translate a missing hole.
  const scale = board.width / studio.width;
  const scaled = ([x, y, z]: FrameVec3): FrameVec3 => [
    x * scale,
    y * scale,
    z * scale,
  ];
  const tolerance = studio.width * 0.001;
  const [x, y, z] = scaled(studio.center);
  const radius = Math.min(...lip.wells.map((w) => w.radius));
  if (
    !(Math.abs(scale - 1) < 0.01) ||
    Math.abs(studio.height * scale - board.height) > tolerance ||
    Math.abs(x - board.center[0]) > tolerance ||
    Math.abs(z - board.center[2]) > tolerance ||
    Math.abs(y - board.center[1]) > radius / 2
  )
    return false;
  const original = printedInsert(high, studio, lip);
  const simplified = printedInsert(low, board, {
    ...lip,
    frame: { ...lip.frame, origin: scaled(lip.frame.origin), scale },
  });
  if (
    !original ||
    !simplified ||
    original.corners.length !== lip.outline.length ||
    simplified.corners.length * 3 < lip.outline.length * 2 ||
    simplified.bounds.width < lip.width * 0.75 ||
    simplified.bounds.height < lip.height * 0.75
  )
    return false;
  // A recess across a whole row is not a set of distinct tubes. Check the
  // metal between staggered neighbors as well as each blind bore floor.
  const wells = [...lip.wells].sort((a, b) => a.z - b.z);
  return wells.every((w, i) => {
    if (
      !original.open(w) ||
      !simplified.open(w) ||
      Math.abs(original.depth(w.x, w.z) - simplified.depth(w.x, w.z)) >
        w.radius / 2 ||
      (i && w.x * wells[i - 1].x >= 0)
    )
      return false;
    return wells.slice(Math.max(0, i - 2), i).every((b) => {
      const u = (w.x + b.x) / 2,
        v = (w.z + b.z) / 2;
      return (
        Math.abs(original.depth(u, v)) <= radius / 4 &&
        Math.abs(simplified.depth(u, v)) <= radius / 4
      );
    });
  });
}

export function confirmedPitchedBanks(
  studio: readonly IMiniatureSurface[],
  board: readonly IMiniatureSurface[],
  pairs: ReadonlyMap<IRemoval, IRemoval>,
): ReadonlySet<IRemoval> | undefined {
  const banks = [...pairs].filter(
    ([, r]) =>
      r.openings === 5 &&
      !r.rear &&
      (r.location === L.LEFT_TORSO || r.location === L.RIGHT_TORSO),
  );
  if (banks.length !== 2) return;
  const [[, a], [, b]] = banks;
  if (
    a.location === b.location ||
    Math.sign(a.center[0]) === Math.sign(b.center[0]) ||
    distance([-a.center[0], a.center[1], a.center[2]], b.center) >
      a.width * 0.001
  )
    return;
  const high = stripMesh(studio, G.Upper),
    low = stripMesh(board, G.Upper);
  if (banks.every(([coarse, fine]) => confirmsPlate(high, low, fine, coarse)))
    return new Set(banks.map(([r]) => r));
}
