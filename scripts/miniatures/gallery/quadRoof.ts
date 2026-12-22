/**
 * A rigid quad may combine hull, legs and both roof weapons in one shell.
 * A bounding box through that shell also catches the cockpit and front leg.
 * Follow the visible bore's own connected protrusion to its supporting rim.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { merge } from '@/components/gameplay/miniatureAssets/surfaces';
import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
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

import { connectedVertices } from '../articulation';
import { barrelAxis } from './barrelAxis';
import { pairedBarrel } from './barrels';
import { galleryCutPlan } from './cuts';
import { pairedRoofRack, type IRoofRack } from './quadRoofRack';
import {
  barrelShape,
  frontFace,
  removalShortfall,
  sliceHardware,
  supported,
} from './stripCandidates';
import { galleryBounds, galleryEyes, stripMesh, StripEdits } from './stripMesh';
import { countOpenSeams } from './verifySeams';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Body = IStripResult['surfaces'];
type Plan = ReturnType<typeof galleryCutPlan>;

interface IRoofCannon {
  readonly body: Body;
  readonly gun: IRemoval;
  readonly removed: Body;
  readonly cut: ISectionCut;
}

/** Also returns the removed faces and the cut so an own-print fit can keep
 * the barrel ahead of the plane as its stock piece. */
export function roofCannon(
  surfaces: Body,
  location: L,
): IRoofCannon | undefined {
  const { height } = galleryBounds(surfaces);
  const { eye } = galleryEyes(surfaces, G.Lower);
  if (!eye.has || eye.lo[0] >= 0 || eye.hi[0] <= 0 || eye.lo[1] <= 0) return;
  const mesh = stripMesh(surfaces, G.Lower);
  if (mesh.shells.length !== 1) return;
  // Begin halfway from the bearing to the visor. A barrel on top of
  // the body must extend past the glass and seat on a wider shoulder.
  const d = eye.lo[1] / 2;
  const parts = sliceHardware(mesh, d, 1, new Uint8Array([1]));
  const right = location === L.RIGHT_TORSO;
  const candidates = parts.flatMap(
    ({ shell, lo, hi, ring, crossings, protected: guard }) => {
      if (
        guard ||
        crossings < 6 ||
        hi[1] <= eye.hi[1] ||
        (right ? lo[0] <= eye.hi[0] : hi[0] >= eye.lo[0]) ||
        lo[2] <= eye.lo[2]
      )
        return [];
      const piece = { kind: 'trim' as const, shell, lo, hi, ring };
      if (!barrelShape(piece, height)) return [];
      const c = supported(mesh, piece, 1, height);
      if (!c || c.reach < 3 * Math.max(c.width, c.height)) return [];
      const axis = barrelAxis(mesh, c, 1);
      if (!axis || axis.frame.forward[1] < 0.99) return [];
      return [{ c, axis }];
    },
  );
  if (candidates.length !== 1) return;
  const [{ c, axis }] = candidates;
  const { center, width, height: h, reach } = c;
  const [x, , z] = center;
  const { triangle } = frontFace(mesh, undefined, x, z, 1);
  if (triangle === undefined) return;
  const { indices, positions } = mesh;
  const ahead = (v: number) => positions[3 * v + 1] > d;
  const root = connectedVertices(positions.length / 3, indices, ahead);
  const first = indices[3 * triangle];
  if (!ahead(first)) return;
  const id = root(first),
    selected: number[] = [];
  for (let t = 0; t < indices.length; t += 3) {
    let touches = false;
    for (let j = 0; j < 3; j++) {
      const v = indices[t + j];
      if (!ahead(v) || root(v) !== id) continue;
      if (
        positions[3 * v] < c.lo[0] ||
        positions[3 * v] > c.hi[0] ||
        positions[3 * v + 1] > c.hi[1] ||
        positions[3 * v + 2] < c.lo[2] ||
        positions[3 * v + 2] > c.hi[2]
      )
        return;
      touches = true;
    }
    if (touches) selected.push(t / 3);
  }
  const edits = new StripEdits(mesh);
  if (!edits.remove(selected)) return;
  // Limit clipping to the connected tube. The runtime capper can join
  // complementary paint edges one float apart. Check the resulting seam.
  const cut: ISectionCut = {
    section: right ? S.RIGHT_TORSO : S.LEFT_TORSO,
    group: G.Lower,
    mode: Mode.CLIP_AND_CAP,
    plane: { point: center, normal: [0, 1, 0] },
    clipBounds: true,
    bounds: { lo: mesh.shells[0].lo, hi: mesh.shells[0].hi },
  };
  const clipped = segmentBodySurfaces(
    edits.removed(surfaces),
    [cut.section],
    [cut],
  );
  if (!clipped.capTriangles || !clipped.removedTriangles) return;
  const body = merge([...edits.apply(surfaces), ...clipped.surfaces]);
  const bare = stripMesh(body, G.Lower);
  if (
    bare.shells.length !== 1 ||
    countOpenSeams(surfaces, body, [cut]) ||
    Math.abs(frontFace(bare, undefined, x, z, 1).depth - d) > height * 1e-5
  )
    return;
  const gun: IRemoval = {
    location,
    rear: false,
    kind: 'trim',
    center,
    width,
    height: h,
    reach,
    axis,
    removedTriangles: clipped.removedTriangles,
    capTriangles: clipped.capTriangles,
  };
  return { body, gun, removed: edits.removed(surfaces), cut };
}

/**
 * Move a rigid quad's flank plane to the inboard edge of a roof gun's
 * shaft, on the gun's side. The plane must stay outboard of an upright
 * cockpit cut ahead of the bearing and below the top of the flank cut.
 */
export function flankWallCut(
  side: ISectionCut | undefined,
  cockpit: ISectionCut | undefined,
  gun: IRemoval,
): ISectionCut | undefined {
  const right = gun.location === L.RIGHT_TORSO;
  const head = cockpit?.bounds;
  if (
    !side?.bounds ||
    !gun.axis ||
    !head ||
    cockpit.plane.normal[1] !== 1 ||
    cockpit.plane.point[1] <= 0 ||
    !side.clipBounds ||
    side.mode !== Mode.CLIP_AND_CAP
  )
    return;
  const [x, y] = gun.center;
  // Cut at the inboard edge of the shaft. Using the wider collar can
  // sever the thin back plate behind the receiver on a reduced mesh.
  const wall = x - ((right ? 1 : -1) * gun.axis.width) / 2;
  if (
    (right ? wall <= head.hi[0] : wall >= head.lo[0]) ||
    y >= side.bounds.hi[1]
  )
    return;
  return { ...side, plane: { ...side.plane, point: [wall, 0, 0] } };
}

function plan(
  geometry: IGalleryGeometry,
  gun: IRemoval,
  { body: surfaces, rack, housing }: IRoofRack,
) {
  const plan = galleryCutPlan(surfaces, geometry);
  const right = gun.location === L.RIGHT_TORSO;
  const id = right ? S.RIGHT_TORSO : S.LEFT_TORSO;
  const side = plan.refined.find((c) => c.section === id);
  const cockpit = plan.refined.find((c) => c.section === S.HEAD);
  const adjusted = flankWallCut(side, cockpit, gun);
  if (!adjusted || !side?.bounds) return;
  const wall = adjusted.plane.point[0];
  const refined = plan.refined.map((c) => (c === side ? adjusted : c));
  const check = createSectionGeometryCheck(surfaces);
  if (!rack.reach) return;
  // The central pivot and its two feet are welded to the roof. Follow the
  // outer housing to the deck, independent of the smaller usable opening.
  const { reach } = rack;
  const [cx, , cz] = housing.frame.origin;
  const floor = cz - housing.height / 2 - 1.4 * reach;
  const half = housing.width / 2 + reach;
  const { lower } = galleryBounds(surfaces);
  const carrier: ISectionCut = {
    section: id,
    group: G.Lower,
    mode: Mode.CLIP_AND_CAP,
    clipBounds: true,
    plane: { point: [0, 0, floor], normal: [0, 0, 1] },
    bounds: {
      lo: [cx - half, lower.lo[1], floor - reach],
      hi: [cx + half, 0, lower.hi[2]],
    },
  };
  if (
    (right ? cx + half >= wall : cx - half <= wall) ||
    floor <= side.bounds.lo[2] ||
    check(carrier).length
  )
    return;
  refined.push(carrier);
  if (
    check(adjusted).length ||
    !closedCascade(surfaces, refined, adjusted, geometry.configuration)
  )
    return;
  // A closed seam alone cannot rule out a detached, capped armor shard.
  const damaged = segmentBodySurfaces(surfaces, [id], [adjusted, carrier]);
  if (stripMesh(damaged.surfaces, G.Lower).shells.length !== 1) return;
  return { seed: plan.seed, refined };
}

export function pairedQuadRoof(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
):
  | { high: IStripResult; low: IStripResult; studio: Plan; board: Plan }
  | undefined {
  if (
    !geometry.rigid ||
    geometry.configuration !== C.QUAD ||
    status.issues ||
    status.weapons.length !== 2
  )
    return;
  const ppc = status.weapons.find((w) => parseStyle(w.style).family === 'ppc');
  const rack = status.weapons.find(
    (w) => isLauncherStyle(w.style) && launcherOpenings(w.style) === 6,
  );
  const location = ppc?.location;
  if (
    !ppc ||
    !rack ||
    (location !== L.RIGHT_TORSO && location !== L.LEFT_TORSO) ||
    location !== rack.location ||
    ppc.isRearMounted !== false ||
    rack.isRearMounted !== false
  )
    return;
  const target = { location, rear: false };
  const warning = removalShortfall(target, 0, 1);
  const missing = removalShortfall({ ...target, openings: 6 }, 0, 1);
  if (
    [high, low].some(
      (s) =>
        s.removals.length ||
        !s.warnings.includes(warning) ||
        !s.warnings.includes(missing),
    )
  )
    return;
  const a = roofCannon(high.surfaces, location);
  const b = a && roofCannon(low.surfaces, location);
  if (!a || !b || !pairedBarrel(b.gun, a.gun)) return;
  const plate = pairedRoofRack(a.body, b.body, location);
  if (!plate) return;
  const studio = plan(geometry, a.gun, plate.high);
  const board = studio && plan(geometry, b.gun, plate.low);
  if (!studio || !board) return;
  const apply = (
    gun: IRemoval,
    source: IStripResult,
    r: typeof plate.high,
  ) => ({
    surfaces: r.body,
    removals: [gun, r.rack],
    warnings: source.warnings.filter((w) => w !== warning && w !== missing),
  });
  return {
    high: apply(a.gun, high, plate.high),
    low: apply(b.gun, low, plate.low),
    studio,
    board,
  };
}
