/**
 * Follow a pair of matching launcher plates down a rigid quad's sloping
 * shoulder. Its outer plate can straddle the nominal waist but must be
 * attached to the inner plate's actual carrier, above the moving legs.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { isPodProfile } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { clearCarrierOutlet } from './carrierOutlet';
import { launcherOutline } from './launcherOutline';
import { printedInsert } from './printedInsert';
import { pairedRemovals } from './registration';
import { distance } from './seats';
import { removeCandidate } from './strip';
import { backs, removalShortfall, supported } from './stripCandidates';
import { launcherPlate } from './stripLaunchers';
import {
  galleryBounds,
  stripMesh,
  StripEdits,
  type IStripMesh,
} from './stripMesh';

interface ICarrierPairing {
  readonly high: IStripResult;
  readonly low: IStripResult;
  readonly pairs: ReadonlyMap<IRemoval, IRemoval>;
}

const flanks = [L.LEFT_TORSO, L.RIGHT_TORSO];

/** Each inner plate was removed by the ordinary scan. Only its matching,
 * separately supported sibling can fill the second request on this side. */
function completeCarriers(
  source: IStripResult,
  waist: number,
  openings: number,
): IStripResult | undefined {
  const mesh = stripMesh(source.surfaces, G.Lower);
  const { height, floor } = galleryBounds(source.surfaces);
  const hip = floor + (height * waist) / 100;
  const edits = new StripEdits(mesh);
  const warnings = source.warnings.slice(),
    removals = source.removals.slice();
  for (const location of flanks) {
    const target = { location, rear: false, openings, mortar: false, count: 2 };
    const warning = warnings.indexOf(removalShortfall(target, 1, 2));
    const inner = source.removals.find((r) => r.location === location);
    if (
      warning < 0 ||
      !inner?.face ||
      !inner.reach ||
      inner.openings !== openings ||
      inner.rear ||
      inner.kind !== 'shell' ||
      inner.center[2] < hip ||
      inner.capTriangles
    )
      return;
    const support = mesh.shells.find((s) => backs(mesh, s, inner));
    const sign = location === L.LEFT_TORSO ? -1 : 1;
    if (
      !support ||
      support.triangles.some((t) => mesh.protectedFaces.has(t)) ||
      (sign < 0 ? support.hi[0] >= 0 : support.lo[0] <= 0)
    )
      return;
    const possible = mesh.shells.flatMap(({ id, lo, hi, triangles }) => {
      if (
        lo[2] >= hip ||
        hi[2] <= hip ||
        (sign * (lo[0] + hi[0])) / 2 <= sign * inner.center[0] ||
        triangles.some((t) => mesh.protectedFaces.has(t))
      )
        return [];
      const piece = { kind: 'shell' as const, shell: id, lo, hi };
      if (
        !launcherPlate(mesh, piece, 1, height, openings, () =>
          launcherOutline(mesh, id, 1, openings),
        )
      )
        return [];
      const fit = supported(mesh, piece, 1, height, true);
      return fit?.support === support.id ? [fit] : [];
    });
    if (possible.length !== 1) return;
    const [fit] = possible;
    const tolerance = Math.min(inner.width, inner.height) * 0.01;
    if (
      fit.center[2] >= hip ||
      distance(inner.center, fit.center) < inner.width ||
      Math.max(
        Math.abs(fit.width - inner.width),
        Math.abs(fit.height - inner.height),
        Math.abs(fit.reach - inner.reach),
      ) > tolerance
    )
      return;
    const outer = removeCandidate(mesh, edits, target, fit, height);
    if (
      !outer?.face ||
      outer.capTriangles ||
      distance(outer.face.frame.forward, inner.face.frame.forward) > 0.002
    )
      return;
    removals.push(outer);
    warnings.splice(warning, 1);
  }
  return { surfaces: edits.apply(source.surfaces), removals, warnings };
}

/** Keep the raw board evidence. Every studio center must hit a recessed
 * floor on the coarse shell. When a coarse bore survived, test the whole
 * central patch there too, even if the simplified rim became triangular. */
function confirms(mesh: IStripMesh, board: IRemoval, studio: IRemoval) {
  const lip = studio.face,
    low = board.face;
  if (
    !lip?.wells ||
    lip.wells.length !== studio.openings ||
    !low ||
    !isPodProfile(lip) ||
    !isPodProfile(low) ||
    low.projected ||
    lip.projected ||
    low.ramp ||
    lip.ramp ||
    (low.wells?.length && low.wells.length !== board.openings) ||
    Math.max(
      distance(board.center, studio.center),
      Math.abs(board.width - studio.width),
      Math.abs(board.height - studio.height),
    ) >
      studio.width * 0.01 ||
    distance(low.frame.forward, lip.frame.forward) > 0.002
  )
    return false;
  const insert = printedInsert(mesh, board, lip);
  if (
    !insert ||
    insert.corners.length < 3 ||
    insert.bounds.width < lip.width / 2 ||
    insert.bounds.height < lip.height / 2
  )
    return false;
  const local = invertFrame(lip.frame);
  return lip.wells.every((w) => {
    if (w.extension) return false;
    if (!low.wells) return insert.open(w);
    const d = insert.depth(w.x, w.z);
    if (!(d > w.radius / 2 && d < 2 * w.radius)) return false;
    const at = applyFrame(lip.frame, [w.x, 0, w.z]);
    return low.wells.some((b) => {
      if (b.extension || Math.abs(w.radius - b.radius) > w.radius / 4)
        return false;
      const center = applyFrame(low.frame, [b.x, 0, b.z]);
      if (distance(center, at) > Math.min(w.radius, b.radius) / 2) return false;
      const [x, , z] = applyFrame(local, center);
      return insert.open({ x, z, radius: w.radius });
    });
  });
}

/** Both sides and both resolutions must agree before either outer shell
 * is dropped. Stock guns on a neighboring face keep their own warnings. */
export function pairedCarrierRacks(
  studio: IStripResult,
  board: IStripResult,
  original: readonly IMiniatureSurface[],
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): ICarrierPairing | undefined {
  if (
    !geometry.rigid ||
    geometry.configuration !== C.QUAD ||
    status.issues ||
    studio.removals.length !== 2 ||
    board.removals.length !== 2
  )
    return;
  const racks = status.weapons.filter((w) => isLauncherStyle(w.style));
  if (
    racks.length !== 4 ||
    racks.some((w) => w.isRearMounted || w.style !== racks[0].style) ||
    flanks.some(
      (location) => racks.filter((w) => w.location === location).length !== 2,
    )
  )
    return;
  const openings = launcherOpenings(racks[0].style);
  if (openings < 4) return;
  const high = completeCarriers(studio, geometry.waist, openings);
  const low = high && completeCarriers(board, geometry.waist, openings);
  if (!high || !low) return;
  const pairs = pairedRemovals(high.removals, low.removals);
  if (pairs.size !== 4) return;
  const mesh = stripMesh(original, G.Lower);
  for (const [coarse, fine] of pairs) if (!confirms(mesh, coarse, fine)) return;
  const clean = clearCarrierOutlet(high, low, status);
  return { ...(clean ?? { high, low }), pairs };
}
