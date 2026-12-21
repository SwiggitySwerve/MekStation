/**
 * Two parallel chest lenses can sit diagonally below the neck. A worn
 * rim can make the center ray stop on the lens instead of the armor.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';

import type { ICandidate } from './stripCandidates';
import type { IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import { barrelAxis } from './barrelAxis';
import { sleeveSupport, visibleInsert } from './lensSleeve';
import { frontPlate } from './shoulderContacts';
import { backs, frontFace, supported } from './stripCandidates';
import { stripMesh } from './stripMesh';
import { matchesLensShaft } from './stripPairedLenses';
import { attachedOnlyTo, span } from './stripShellGeometry';

type Collar = Pick<IRemoval, 'width' | 'height' | 'center' | 'reach' | 'kind'>;

function diagonal(a: Collar, b: Collar) {
  const w = a.width;
  const rise = b.center[2] - a.center[2];
  const run = Math.abs(b.center[0]) - Math.abs(a.center[0]);
  return (
    a.kind === 'shell' &&
    b.kind === 'shell' &&
    a.center[0] * b.center[0] > 0 &&
    run > w &&
    run < 2 * w &&
    rise > run &&
    rise < 3 * w &&
    a.center[1] > 0 &&
    Math.abs(a.center[1] - b.center[1]) < w * 0.03 &&
    [a.height, b.width, b.height].every((v) => Math.abs(v - w) < w * 0.03) &&
    !!a.reach &&
    !!b.reach &&
    a.reach > w * 0.2 &&
    a.reach < w * 0.5 &&
    Math.abs(a.reach - b.reach) < w * 0.03
  );
}

/** Recover only a wholly contained, visible insert with the same
 * dimensions and contacts as its measured companion. No center ray,
 * apparent symmetry or color by itself identifies a lens. */
export function diagonalTorsoLenses(
  mesh: IStripMesh,
  candidates: readonly ICandidate[],
  height: number,
  location: MechLocation,
  loadout: readonly IMiniatureMount[],
): readonly (ICandidate & Pick<IRemoval, 'supportAxis'>)[] | undefined {
  if (candidates.length !== 2) return;
  const [inner, outer] = [...candidates].sort(
    (a, b) => a.center[2] - b.center[2],
  );
  if (
    inner.kind !== 'shell' ||
    outer.kind !== 'shell' ||
    inner.insert !== undefined ||
    outer.insert === undefined ||
    inner.support === undefined ||
    outer.support === undefined ||
    inner.support === outer.support
  )
    return;
  const styles = loadout
    .filter((m) => m.location === location && !m.isRearMounted)
    .map(weaponModuleStyle)
    .filter((s) => !!s);
  if (styles.length !== 2 || styles[0] !== styles[1]) return;
  const insert = mesh.shells[inner.support];
  const peer = mesh.shells[outer.insert];
  const w = inner.width;
  if (
    !insert.lo.every(
      (_, i) => Math.abs(span(insert, i) - span(peer, i)) < 0.1 * w,
    ) ||
    inner.hi[1] - insert.hi[1] > 0.15 * w ||
    Math.abs(inner.hi[1] - outer.hi[1]) > 0.03 * w ||
    Math.abs(inner.lo[1] - outer.lo[1]) > 0.03 * w
  )
    return;
  const fitted = supported(mesh, { ...inner, insert: insert.id }, 1, height);
  if (!fitted || fitted.support !== outer.support || !diagonal(fitted, outer))
    return;
  const sibling = barrelAxis(mesh, outer, 1);
  if (
    !sibling ||
    sibling.frame.forward[1] < 0.9995 ||
    !matchesLensShaft(mesh, outer, sibling)
  )
    return;
  const supportAxis = sleeveSupport(mesh, fitted);
  if (!supportAxis || supportAxis.frame.forward[1] < 0.9995) return;
  for (const c of [fitted, outer]) {
    const lens = mesh.shells[c.insert!];
    if (
      !visibleInsert(mesh, c) ||
      !attachedOnlyTo(mesh, lens, [c.shell, outer.support]) ||
      !attachedOnlyTo(mesh, mesh.shells[c.shell], [lens.id, outer.support])
    )
      return;
  }
  return [{ ...fitted, supportAxis }, outer];
}

/** Assign only the front plate below the neck to the flank. Both
 * stripped collars must expose the same unprotected supporting shell. */
export function diagonalChestPlate(
  body: readonly IMiniatureSurface[],
  head: ISectionCut,
  side: ISectionCut,
  roots: readonly IRemoval[],
  inner: number,
): ISectionCut | undefined {
  const sign = side.plane.normal[0];
  if (
    roots.length !== 2 ||
    head.plane.normal[2] !== 1 ||
    side.bounds ||
    Math.abs(sign) !== 1
  )
    return;
  const [low, high] = [...roots].sort((a, b) => a.center[2] - b.center[2]);
  const neck = head.plane.point[2];
  if (
    !diagonal(low, high) ||
    roots.some(
      (r) =>
        !r.axis ||
        r.rear ||
        r.openings ||
        r.axis.frame.forward[1] < 0.9995 ||
        sign * r.center[0] <= 0 ||
        sign * r.center[0] + r.width / 2 >= sign * side.plane.point[0] ||
        r.center[2] + r.height / 2 >= neck,
    )
  )
    return;
  const mesh = stripMesh(body, side.group);
  const hits = roots.map((r) =>
    frontFace(mesh, undefined, r.center[0], r.center[2], 1),
  );
  const support = hits[0].shell;
  if (
    support === undefined ||
    hits.some(
      (hit, i) =>
        hit.shell !== support ||
        hit.triangle === undefined ||
        mesh.protectedFaces.has(hit.triangle) ||
        !backs(mesh, mesh.shells[support], roots[i]),
    )
  )
    return;
  return frontPlate(side, low, inner, neck);
}
