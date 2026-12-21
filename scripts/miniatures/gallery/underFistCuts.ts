/**
 * A curled fist can project across the shoulder plane and wrap around
 * an underslung gun. The barrel socket stays with its forearm.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IStripMesh } from './stripMesh';
import type { IStripResult } from './types';

import { armNeighbors } from './armLinks';
import { selectsExactly } from './cutsShell';
import { envelope, supportedHand } from './repairArm';
import { backs } from './stripCandidates';
import { StripSupports } from './stripSupports';
import { createSectionGeometryCheck } from './verifySections';

export function underFistCuts(
  mesh: IStripMesh,
  { surfaces, removals }: IStripResult,
): ISectionCut[] | undefined {
  const left = removals.filter((r) => r.location === L.LEFT_ARM);
  const [root] = left;
  if (left.length !== 1 || root.rear || !root.axis || root.kind !== 'shell')
    return;
  const housing = mesh.shells.find((s) => backs(mesh, s, root));
  if (!housing || housing.lo[1] >= 0 || housing.hi[0] >= 0) return;
  const contacts = new StripSupports(mesh);
  const joints = armNeighbors(mesh, contacts, [housing]);
  // The palm alone clears the top of the bore. The forearm and wrist
  // ball both touch the housing and the base of this same palm.
  const palms = joints.filter(
    (s) => s.lo[2] > root.center[2] + root.height / 2,
  );
  if (joints.length !== 3 || palms.length !== 1) return;
  const [palm] = palms;
  const links = [housing, ...joints.filter((s) => s !== palm)];
  if (
    palm.lo[1] <= 0 ||
    !links.every((s) => contacts.neighbors(palm.id).includes(s.id))
  )
    return;
  const reached = new Set([palm]);
  for (const s of reached) {
    for (const id of contacts.neighbors(s.id)) {
      const next = mesh.shells[id];
      if (!links.includes(next)) reached.add(next);
    }
  }
  const fist = [...reached],
    reach = [...links, ...fist];
  if (
    fist.length < 4 ||
    fist.some((s) => s.lo[1] < palm.lo[1] || s.lo[2] <= root.center[2]) ||
    reach.some(
      (s) =>
        s.hi[0] >= 0 || s.triangles.some((t) => mesh.protectedFaces.has(t)),
    ) ||
    !supportedHand(mesh, fist, links, surfaces, 0)
  )
    return;
  // The elbow bearing overlaps the forearm casting. Keep both upper
  // contacts together and verify the exact runtime selection on this mesh.
  const parents = armNeighbors(mesh, contacts, reach);
  if (
    parents.length !== 2 ||
    !contacts.neighbors(parents[0].id).includes(parents[1].id)
  )
    return;
  const bounds = envelope(fist);
  const edge = Math.min(...parents.map((s) => (s.lo[2] + s.hi[2]) / 2));
  if (edge <= bounds.hi[2]) return;
  const elbow = (bounds.hi[2] + edge) / 2;
  const group = G.Upper,
    mode = Mode.REMOVE_SHELLS;
  const hand: ISectionCut = {
    section: S.LEFT_HAND,
    group,
    mode,
    bounds,
    plane: { point: [0, root.center[1], 0], normal: [0, 1, 0] },
  };
  const forearm: ISectionCut = {
    section: S.LEFT_FOREARM,
    group,
    mode,
    bounds: envelope(reach),
    plane: { point: [0, 0, elbow], normal: [0, 0, -1] },
  };
  const check = createSectionGeometryCheck(surfaces);
  if (
    selectsExactly(surfaces, mesh, hand, fist) &&
    selectsExactly(surfaces, mesh, forearm, reach) &&
    !check(hand).length &&
    !check(forearm).length
  )
    return [forearm, hand];
}
