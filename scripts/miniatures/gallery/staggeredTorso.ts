/**
 * A forward cockpit can sit between a high dorsal gun and a low chest rack.
 * Keep both carrier volumes local to the observed sockets.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { pairedEnvelope } from './barrels';
import { galleryCutPlan } from './cuts';
import { selectsExactly } from './cutsShell';
import { pairedBoardSocket } from './pods';
import { matchedStockRemovals, pairedRemovals } from './registration';
import { envelope } from './repairArm';
import { backs } from './stripCandidates';
import { galleryBounds, galleryEyes, stripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

function inspect(
  { surfaces }: IStripResult,
  geometry: IGalleryGeometry,
  gun: IRemoval,
  rack: IRemoval,
) {
  const { eye, headGroup } = galleryEyes(surfaces, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return;
  const sign = rack.location === L.RIGHT_TORSO ? 1 : -1;
  const edge = sign * rack.center[0] - rack.width / 2;
  const top = rack.center[2] + rack.height / 2 + rack.width / 10;
  if (
    edge <= sign * (sign > 0 ? eye.hi : eye.lo)[0] ||
    top >= eye.lo[2] ||
    gun.center[1] >= 0 ||
    rack.center[1] <= eye.hi[1]
  )
    return;
  const plan = galleryCutPlan(surfaces, geometry);
  const head = plan.refined.find((c) => c.section === S.HEAD);
  const lower = plan.refined.find(
    (c) => c.section === (sign > 0 ? S.RIGHT_TORSO : S.LEFT_TORSO),
  );
  const upper = plan.refined.find(
    (c) => c.section === (sign > 0 ? S.LEFT_TORSO : S.RIGHT_TORSO),
  );
  if (
    !head?.bounds ||
    !head.clipBounds ||
    head.plane.normal[1] !== 1 ||
    !lower ||
    !upper ||
    [lower, upper].some(
      (c) => c.group !== G.Upper || c.mode !== Mode.CLIP_AND_CAP || c.bounds,
    ) ||
    lower.plane.normal[0] !== sign ||
    upper.plane.normal[0] !== -sign ||
    gun.center[2] <= head.bounds.hi[2] ||
    rack.center[2] >= head.bounds.lo[2] ||
    sign * rack.center[0] + rack.width / 2 >= sign * lower.plane.point[0] ||
    -sign * gun.center[0] + gun.width / 2 >= -sign * upper.plane.point[0]
  )
    return;

  const mesh = stripMesh(surfaces, G.Upper);
  const carrier = mesh.shells.find((s) => backs(mesh, s, gun));
  const hull = mesh.shells.find((s) => backs(mesh, s, rack));
  if (
    !carrier ||
    !hull ||
    hull.lo[0] >= 0 ||
    hull.hi[0] <= 0 ||
    carrier.lo[2] <= eye.hi[2]
  )
    return;
  const contacts = new ShellContacts(mesh);
  const neighbors = contacts.neighbors(carrier.id);
  if (neighbors.length !== 1) return;
  const riser = mesh.shells[neighbors[0]];
  const parts = [carrier, riser],
    bounds = envelope(parts);
  if (
    riser.lo[2] >= carrier.lo[2] ||
    riser.hi[2] >= gun.center[2] ||
    riser.lo[2] < eye.lo[2] ||
    bounds.hi[1] >= 0 ||
    sign * (sign > 0 ? bounds.hi : bounds.lo)[0] >= 0 ||
    parts.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t))) ||
    contacts
      .neighbors(riser.id)
      .some((id) => id !== carrier.id && id !== hull.id)
  )
    return;
  const roof: ISectionCut = {
    section: upper.section,
    group: G.Upper,
    mode: Mode.REMOVE_SHELLS,
    plane: { point: [0, 0, bounds.lo[2]], normal: [0, 0, 1] },
    bounds,
  };
  if (!selectsExactly(surfaces, mesh, roof, parts)) return;

  // Restrict the deeper flank to the lip below the visor. Extending it
  // through the full casting would open the cockpit's side wall.
  const { lo, hi } = galleryBounds(surfaces).upper;
  const chest: ISectionCut = {
    ...lower,
    plane: { point: [sign * edge, 0, 0], normal: lower.plane.normal },
    bounds: { lo, hi: [hi[0], hi[1], top] },
    clipBounds: true,
  };
  const refined = [...plan.refined, roof, chest];
  const check = createSectionGeometryCheck(surfaces);
  if (
    [roof, chest].some(
      (c) =>
        check(c).length ||
        !closedCascade(surfaces, refined, c, geometry.configuration),
    )
  )
    return;
  return {
    plan: { seed: plan.seed, refined },
    bounds,
    joined: contacts.neighbors(riser.id).includes(hull.id),
  };
}

/** Both original removals stay intact. Unmodeled melee equipment still
 * blocks the stock roster and is never treated as another ranged socket. */
export function pairedStaggeredTorso(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
):
  | {
      high: IStripResult;
      low: IStripResult;
      studio: ReturnType<typeof galleryCutPlan>;
      board: ReturnType<typeof galleryCutPlan>;
    }
  | undefined {
  if (
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    [high, low].some((s) => s.warnings.length || s.removals.length !== 3) ||
    status.weapons.length !== 3
  )
    return;
  const sides = high.removals.filter(
    (r) => r.location === L.LEFT_TORSO || r.location === L.RIGHT_TORSO,
  );
  const gun = sides.find((r) => !r.openings),
    rack = sides.find((r) => r.openings);
  if (
    sides.length !== 2 ||
    !gun ||
    !rack ||
    rack.location === gun.location ||
    sides.some((r) => r.rear || r.kind !== 'shell' || r.capTriangles) ||
    !rack.face?.wells ||
    rack.face.wells.length !== rack.openings ||
    !status.weapons.some(
      (w) =>
        w.location === gun.location && parseStyle(w.style).family === 'laser',
    ) ||
    matchedStockRemovals(high.removals, status.weapons) !== 3
  )
    return;
  const pairs = pairedRemovals(high.removals, low.removals);
  const boardGun = low.removals.find((r) => pairs.get(r) === gun);
  const boardRack = low.removals.find((r) => pairs.get(r) === rack);
  if (
    pairs.size !== 3 ||
    !boardGun ||
    !boardRack ||
    !pairedEnvelope(boardGun, gun) ||
    pairedBoardSocket(boardRack, rack).face !== rack.face
  )
    return;
  const studio = inspect(high, geometry, gun, rack);
  const board = studio && inspect(low, geometry, boardGun, boardRack);
  // Simplification can close a hairline gap under the roof. Require the
  // same two shells on both meshes and a real hull joint on at least one.
  if (
    !studio ||
    !board ||
    (!board.joined && !studio.joined) ||
    (['lo', 'hi'] as const).some((k) =>
      studio.bounds[k].some(
        (v, i) => Math.abs(v - board.bounds[k][i]) > gun.width / 10,
      ),
    )
  )
    return;
  return { high, low, studio: studio.plan, board: board.plan };
}
