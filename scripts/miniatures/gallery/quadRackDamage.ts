/**
 * Follow a rigid quadruped's gun and launcher assemblies to their bearings.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  legChainsForConfiguration,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from './types';

import { selectsExactly } from './cutsShell';
import { registerCrownHead } from './quadCrownFit';
import { protectQuadGuards } from './quadGuard';
import { registerQuadGunHousings } from './quadGunHousing';
import { envelope } from './repairArm';
import { backs } from './stripCandidates';
import { galleryEyes, stripMesh, type IStripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';
import { createSectionGeometryCheck } from './verifySections';

/** Follow the actual contacts from the measured plate. Stop at the
 * center hull. Nothing in this assembly may support a leg or the head. */
function rack(
  mesh: IStripMesh,
  contacts: ShellContacts,
  plates: readonly IRemoval[],
  side: ISectionCut,
  knee: number,
  visor: number,
) {
  // Two adjacent panels must rest on this same casting. A neighboring
  // leg plate cannot borrow the other panel's attachment.
  const carrier = mesh.shells.find((s) =>
    plates.every((p) => backs(mesh, s, p)),
  );
  if (!carrier || !side.bounds) return;
  const sign = side.plane.normal[0];
  const wall = side.plane.point[0];
  const hip = side.bounds.lo[2];
  if (
    carrier.lo[0] >= wall ||
    carrier.hi[0] <= wall ||
    carrier.lo[2] >= hip ||
    carrier.hi[2] <= hip ||
    plates.some((p) => sign * p.center[0] <= sign * wall) ||
    (plates.length === 2 &&
      Math.abs(plates[0].center[0] - plates[1].center[0]) <
        Math.min(plates[0].width, plates[1].width) / 2)
  )
    return;
  const parts = new Set([carrier]);
  const supports = new Set<number>();
  for (const s of parts) {
    if (
      (sign < 0 ? -s.hi[0] : s.lo[0]) <= 0 ||
      s.lo[2] <= knee ||
      s.hi[1] >= visor ||
      s.triangles.some((t) => mesh.protectedFaces.has(t))
    )
      return;
    for (const id of contacts.neighbors(s.id)) {
      const next = mesh.shells[id];
      if (next.lo[0] < 0 && next.hi[0] > 0) supports.add(id);
      else parts.add(next);
    }
  }
  if (supports.size !== 1 || parts.size < 2) return;
  const [support] = supports;
  const hull = mesh.shells[support];
  if (hull.lo[2] >= knee || hull.hi[2] <= hip) return;
  return { support, parts: [...parts] };
}

export function registerQuadRackDamage(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
  configuration: MechConfiguration,
): readonly ISectionCut[] {
  const legs = legChainsForConfiguration(configuration);
  if (legs.length !== 4) return cuts;
  if (cuts.some((c) => c.group !== G.Lower))
    return registerCrownHead(body, cuts, paired);
  if (paired.length === 3) return registerQuadGunHousings(body, cuts, paired);
  if (!paired.length)
    return protectQuadGuards(
      body,
      cuts,
      legs.map((leg) => leg.thigh),
    );
  if (
    (paired.length !== 2 && paired.length !== 4) ||
    paired.some(
      (p) =>
        p.kind !== 'shell' ||
        p.rear ||
        !p.openings ||
        !p.reach ||
        p.face?.wells?.length !== p.openings ||
        p.face.projected,
    ) ||
    paired.some((p) => p.openings !== paired[0].openings)
  )
    return cuts;
  const one = (id: S) => {
    const found = cuts.filter((c) => c.section === id);
    return found.length === 1 && found[0].mode === Mode.CLIP_AND_CAP
      ? found[0]
      : undefined;
  };
  let knee = -Infinity;
  for (const { thigh } of legs) {
    const cut = one(thigh);
    if (cut?.plane.normal[2] !== -1) return cuts;
    knee = Math.max(knee, cut.plane.point[2]);
  }
  const head = one(S.HEAD);
  if (!head?.clipBounds || !head.bounds || head.plane.normal[2] !== 1)
    return cuts;
  const { eye } = galleryEyes(body, G.Lower);
  if (!eye.has) return cuts;
  const mesh = stripMesh(body, G.Lower);
  const contacts = new ShellContacts(mesh);
  const check = createSectionGeometryCheck(body);
  const revised = cuts.slice();
  let common: number | undefined;
  let front = -Infinity;
  for (const [id, location, sign] of [
    [S.LEFT_TORSO, L.LEFT_TORSO, -1],
    [S.RIGHT_TORSO, L.RIGHT_TORSO, 1],
  ] as const) {
    const side = one(id),
      plates = paired.filter((p) => p.location === location);
    if (
      !side?.clipBounds ||
      !side.bounds ||
      side.plane.normal[0] !== sign ||
      plates.length !== paired.length / 2
    )
      return cuts;
    const result = rack(mesh, contacts, plates, side, knee, eye.lo[1]);
    if (!result || (common !== undefined && common !== result.support))
      return cuts;
    common = result.support;
    const { parts } = result;
    const { lo, hi } = envelope(parts);
    front = Math.max(front, hi[1]);
    // A low plate on the hull may overlap the bearing's bounding box.
    // Tighten the floor for centroid selection and prove every shell.
    const floor = lo[2] + (side.bounds.lo[2] - lo[2]) / 4;
    const candidate: ISectionCut = {
      section: id,
      group: G.Lower,
      mode: Mode.REMOVE_SHELLS,
      plane: {
        point: [sign < 0 ? hi[0] : lo[0], 0, 0],
        normal: side.plane.normal,
      },
      bounds: { lo: [lo[0], lo[1], floor], hi },
    };
    if (
      !selectsExactly(body, mesh, candidate, parts) ||
      check(candidate).length
    )
      return cuts;
    revised[cuts.indexOf(side)] = candidate;
  }
  // The original neck box can reach back through both rack housings.
  // Keep the rear wall in the gap between the racks and the visor.
  const { lo, hi } = head.bounds;
  const nose: ISectionCut = {
    ...head,
    bounds: {
      lo: [lo[0], Math.max(lo[1], (front + eye.lo[1]) / 2), lo[2]],
      hi,
    },
  };
  if (check(nose).length) return cuts;
  revised[cuts.indexOf(head)] = nose;
  return revised;
}
