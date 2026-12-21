/**
 * Confirm low three-well inserts against both original torso flanks.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { isPodProfile } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import { printedInsert } from './printedInsert';
import { distance } from './seats';
import { stripMesh } from './stripMesh';

/** A pair of tall launchers angled out and down on opposite flanks. */
export function splayedTriples(pair: readonly IRemoval[]): boolean {
  if (pair.length !== 2) return false;
  return [L.LEFT_TORSO, L.RIGHT_TORSO].every((location, i) => {
    const r = pair.find((root) => root.location === location);
    const lip = r?.face;
    const sign = i ? 1 : -1;
    return !!(
      r &&
      !r.rear &&
      r.kind === 'shell' &&
      r.openings === 3 &&
      lip?.wells?.length === 3 &&
      lip.height > lip.width * 1.5 &&
      !lip.ramp &&
      !lip.projected &&
      !lip.wells.some((w) => w.extension) &&
      sign * r.center[0] > r.width &&
      sign * lip.frame.forward[0] > 0 &&
      lip.frame.forward[1] > 0 &&
      lip.frame.forward[2] < 0 &&
      isPodProfile(lip)
    );
  });
}

/** A simplified lip can cut through an edge instead of a mouth. Find the
 * same removed shell and check the original vertices and blind holes in 3D.
 * A surviving measured mouth must agree even if the other tests pass. */
function confirms(mesh: IStripMesh, board: IRemoval, studio: IRemoval) {
  const lip = studio.face!;
  const { frame, outline, wells } = lip;
  const { center, width, height, reach, face } = board;
  if (
    !wells ||
    !reach ||
    board.kind !== 'shell' ||
    board.capTriangles ||
    board.openings !== 3 ||
    board.rear ||
    board.location !== studio.location ||
    distance(center, studio.center) > width * 0.05 ||
    Math.abs(width - studio.width) > width * 0.02 ||
    Math.abs(height - studio.height) > height * 0.03 ||
    face?.ramp ||
    face?.projected
  )
    return false;
  if (
    face?.wells &&
    (face.wells.length !== 3 ||
      !isPodProfile(face) ||
      !wells.every(({ x, z, radius }) =>
        face.wells!.some(
          (w) =>
            !w.extension &&
            Math.abs(w.radius - radius) <= radius / 4 &&
            distance(
              applyFrame(frame, [x, 0, z]),
              applyFrame(face.frame, [w.x, 0, w.z]),
            ) <=
              Math.min(radius, w.radius) / 3,
        ),
      ))
  )
    return false;

  const insert = printedInsert(mesh, board, lip);
  return (
    !!insert &&
    insert.corners.length > outline.length / 2 &&
    insert.bounds.width >= lip.width * 0.75 &&
    insert.bounds.height >= lip.height * 0.75 &&
    wells.every(insert.open)
  );
}

export function confirmedFlankTriples(
  original: readonly IMiniatureSurface[],
  pairs: ReadonlyMap<IRemoval, IRemoval>,
): ReadonlySet<IRemoval> | undefined {
  const flanks = Array.from(pairs).filter(
    ([, r]) =>
      !r.rear && (r.location === L.LEFT_TORSO || r.location === L.RIGHT_TORSO),
  );
  if (!splayedTriples(flanks.map(([, r]) => r))) return;
  const mesh = stripMesh(original, G.Upper);
  if (flanks.every(([board, studio]) => confirms(mesh, board, studio)))
    return new Set(flanks.map(([board]) => board));
}
