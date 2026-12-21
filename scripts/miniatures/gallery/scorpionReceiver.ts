/**
 * The Scorpion's welded PPC case reaches behind and inboard of the side
 * plate. Extending the main cut through the full casting leaves detached pieces.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { pairedQuadRoof } from './quadRoof';
import type { IStripResult } from './types';

import { pairedScorpionThighs } from './scorpionThighs';
import { uprightSlices } from './shoulderContacts';
import { backs } from './stripCandidates';
import { stripMesh } from './stripMesh';
import { countOpenSeams } from './verifySeams';
import { createSectionGeometryCheck } from './verifySections';

type Pair = NonNullable<ReturnType<typeof pairedQuadRoof>>;

function receiver(strip: IStripResult, plan: Pair['studio']) {
  const right = plan.refined.filter((c) => c.section === S.RIGHT_TORSO);
  const [side, roof] = right;
  if (right.length !== 2 || roof.plane.normal[2] !== 1) return;
  return receiverCut(strip, right, side, roof);
}

/** Cut the welded case behind the right roof barrel. `right` lists every
 * right torso cut, `side` is the flank plane and `template` supplies the
 * new cut's mode and clipping. */
export function receiverCut(
  { surfaces, removals }: Pick<IStripResult, 'surfaces' | 'removals'>,
  right: readonly ISectionCut[],
  side: ISectionCut,
  template: ISectionCut,
): { mesh: ReturnType<typeof stripMesh>; cut: ISectionCut } | undefined {
  const guns = removals.filter(
    (r) => r.location === L.RIGHT_TORSO && !r.rear && r.axis,
  );
  if (guns.length !== 1 || !side.bounds || side.plane.normal[0] !== 1) return;
  const [gun] = guns;
  const [x, y, z] = gun.center;
  const mesh = stripMesh(surfaces, G.Lower);
  // The horizontal slicer returns [x, z, -y]. At the shaft center the
  // entire receiver forms one island separate from launcher and legs.
  const parts = uprightSlices(mesh)(z);
  const found = parts.filter(
    (p) => p.lo[0] < x && p.hi[0] > x && p.lo[2] < -y && p.hi[2] > -y,
  );
  if (found.length !== 1) return;
  const [part] = found;
  const { lo, hi } = part;
  const gap = gun.width / 32;
  if (
    part.protected ||
    part.crossings < 3 ||
    !backs(mesh, mesh.shells[part.shell], gun) ||
    lo[0] <= gap ||
    lo[0] >= side.plane.point[0] ||
    -hi[2] >= side.bounds.lo[1] ||
    Math.abs((lo[0] + hi[0]) / 2 - x) > gap ||
    parts.some(
      (other) =>
        other !== part &&
        other.hi[0] >= lo[0] - gap &&
        other.lo[0] <= hi[0] + gap &&
        other.hi[2] >= lo[2] - gap &&
        other.lo[2] <= hi[2] + gap,
    )
  )
    return;
  const cut: ISectionCut = {
    ...template,
    plane: { point: [0, 0, z], normal: [0, 0, 1] },
    bounds: {
      lo: [lo[0] - gap, -hi[2] - gap, z - gap],
      hi: [hi[0] + gap, -lo[2] + gap, hi[1] + gap],
    },
  };
  if (createSectionGeometryCheck(surfaces)(cut).length) return;
  const all = [...right, cut];
  const damaged = segmentBodySurfaces(surfaces, [S.RIGHT_TORSO], all).surfaces;
  if (
    countOpenSeams(surfaces, damaged, all) ||
    stripMesh(damaged, G.Lower).shells.length !== 1
  )
    return;
  // Classifying the housing as a new mounting region would move nearby
  // sockets. Add the damage boundary after projecting the intact hull.
  return { mesh, cut };
}

/** Only apply the extra damage boundary when both detail meshes agree. */
export function withScorpionReceiver(
  stockId: string | undefined,
  pair: Pair | undefined,
): Pair | undefined {
  if (stockId !== 'scorpion-scp-1n' || !pair) return pair;
  const studio = receiver(pair.high, pair.studio);
  const board = studio && receiver(pair.low, pair.board);
  if (!studio || !board) return;
  const thighs = pairedScorpionThighs(
    {
      surfaces: pair.high.surfaces,
      mesh: studio.mesh,
      cuts: pair.studio.refined,
    },
    { surfaces: pair.low.surfaces, mesh: board.mesh, cuts: pair.board.refined },
  );
  if (!thighs) return;
  const high = {
    ...pair.studio,
    damageCuts: [studio.cut],
    scorpionThighs: thighs.studio,
  };
  const low = {
    ...pair.board,
    damageCuts: [board.cut],
    scorpionThighs: thighs.board,
  };
  return { ...pair, studio: high, board: low };
}
