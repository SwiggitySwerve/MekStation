/**
 * A low cockpit can put the central gun well above its ordinary search
 * region. Demand the matching weapon below and a complete clear roof seat.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IStripResult } from './types';

import { barrelAxis } from './barrelAxis';
import { pairedBarrel } from './barrels';
import { winding } from './shellWinding';
import { removeCandidate } from './strip';
import { barrelShape, removalShortfall, supported } from './stripCandidates';
import { onCenterRoof } from './stripCenterRoof';
import { underVisor, visibleLens } from './stripChin';
import { galleryBounds, galleryEyes, stripMesh, StripEdits } from './stripMesh';
import {
  attachedOnlyTo,
  shellWitness,
  witnessedShell,
} from './stripShellGeometry';
import {
  measurePaintedShaft,
  paintedTwin,
  tieredPulse,
} from './translatedOptic';

const roof = {
  location: L.CENTER_TORSO,
  rear: false,
  count: 1,
  mortar: false,
  openings: 0,
};
const chin = { ...roof, location: L.HEAD };
function separateRoof(strip: IStripResult, studio: boolean) {
  const { surfaces, removals, warnings } = strip;
  const missing = removalShortfall(roof, 0, 1);
  if (
    removals.length !== 2 ||
    ![L.LEFT_ARM, L.RIGHT_ARM].every((location) =>
      removals.some((r) => r.location === location && !r.rear && r.axis),
    ) ||
    !warnings.includes(missing) ||
    !warnings.includes(removalShortfall(chin, 0, 1))
  )
    return;
  const { eye, headGroup } = galleryEyes(surfaces, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return;
  const mesh = stripMesh(surfaces, G.Upper),
    { height } = galleryBounds(surfaces);
  const candidates = mesh.shells.flatMap((part) => {
    const { lo, hi, id } = part;
    const p = { kind: 'shell' as const, shell: id, lo, hi };
    if (
      !onCenterRoof(p, eye) ||
      !barrelShape(p, height) ||
      part.triangles.some((t) => mesh.protectedFaces.has(t))
    )
      return [];
    const fit = supported(mesh, p, 1, height);
    if (
      fit?.support === undefined ||
      fit.reach < fit.width * 2 ||
      !attachedOnlyTo(mesh, part, [fit.support])
    )
      return [];
    const lower = paintedTwin(mesh, part, studio);
    if (
      !lower ||
      lower.hi[1] !== eye.hi[1] ||
      lower.lo[2] >= eye.lo[2] ||
      lower.lo[0] >= 0 ||
      lower.hi[0] <= 0
    )
      return [];
    const axis = barrelAxis(mesh, fit, 1);
    if (
      !axis ||
      !visibleLens(mesh, {
        ...fit,
        center: axis.frame.origin,
        width: axis.width,
        height: axis.height,
      }) ||
      !removals.every(
        (r) =>
          r.axis && Math.abs(r.axis.width - axis.width) < axis.width * 0.02,
      )
    )
      return [];
    return [{ fit, lower: shellWitness(lower) }];
  });
  if (candidates.length !== 1) return;
  const edits = new StripEdits(mesh);
  const [{ fit, lower }] = candidates;
  const root = removeCandidate(mesh, edits, roof, fit, height);
  if (
    !root?.axis ||
    root.removedTriangles !== mesh.shells[fit.shell].triangles.length
  )
    return;
  return {
    root,
    lower,
    next: {
      surfaces: edits.apply(surfaces),
      removals: [...removals, root],
      warnings: warnings.filter((w) => w !== missing),
    },
  };
}

/** Only the confirmed lower copy can own stray eye paint. Its entire
 * closed shell must attach exclusively to the separate cockpit block. */
function separateChin({
  next,
  lower,
}: NonNullable<ReturnType<typeof separateRoof>>) {
  const { surfaces } = next;
  const mesh = stripMesh(surfaces, G.Upper);
  const part = witnessedShell(mesh, lower);
  if (!part || !winding(mesh, part).closed) return;
  const { height } = galleryBounds(surfaces);
  const { eye } = galleryEyes(surfaces, G.Upper);
  const seat = measurePaintedShaft(mesh, part, height, roof.location)?.seat;
  if (
    seat?.support === undefined ||
    !underVisor(eye, height, part.lo[0], part.hi[0], seat.center[2]) ||
    !attachedOnlyTo(mesh, part, [seat.support])
  )
    return;
  // Restrict the exemption to the shaft itself. Helmet, glint and every
  // other protected triangle remain guarded by the ordinary edit checks.
  const protectedFaces = new Set(mesh.protectedFaces);
  for (const t of part.triangles)
    if (mesh.materialByTriangle[t] === M.Eye) protectedFaces.delete(t);
  const scoped = { ...mesh, protectedFaces };
  const edits = new StripEdits(scoped);
  const root = removeCandidate(scoped, edits, chin, seat, height);
  if (!root?.axis || root.removedTriangles !== part.triangles.length) return;
  return {
    root,
    next: {
      surfaces: edits.apply(surfaces),
      removals: [...next.removals, root],
      warnings: next.warnings.filter((w) => w !== removalShortfall(chin, 0, 1)),
    },
  };
}

export function pairedDorsalLaser(
  strips: { high: IStripResult; low: IStripResult },
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): { high: IStripResult; low: IStripResult } | undefined {
  if (!tieredPulse(geometry, status)) return;
  const high = separateRoof(strips.high, true),
    low = high && separateRoof(strips.low, false);
  if (!high || !low || !pairedBarrel(low.root, high.root)) return;
  const highChin = separateChin(high);
  const lowChin = highChin && separateChin(low);
  if (highChin && lowChin && pairedBarrel(lowChin.root, highChin.root))
    return { high: highChin.next, low: lowChin.next };
  return { high: high.next, low: low.next };
}
