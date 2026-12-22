/**
 * Two separate chest inserts on a stepped casting. The upper copy can
 * cross the bottom corner of the helmet paint mask by a narrow stripe.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { barrelAxis, barrelFaces, seatedBarrel, section } from './barrelAxis';
import { pairedBarrel } from './barrels';
import { galleryCutPlan } from './cuts';
import { selectsExactly } from './cutsShell';
import { envelope } from './repairArm';
import { matchesShaftTwin } from './shaftTwin';
import {
  backs,
  barrelShape,
  frontFace,
  removalShortfall,
  supported,
  type ICandidate,
} from './stripCandidates';
import {
  galleryBounds,
  galleryEyes,
  stripMesh,
  StripEdits,
  type IStripMesh,
} from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];
type Plan = ReturnType<typeof galleryCutPlan>;

/** The real head has its own shell carrying all glass. A shaft and its
 * socket must each touch only the other part and the central trunk. */
function sockets(source: IStripResult, sign: number) {
  const { surfaces } = source;
  const { eye, headGroup } = galleryEyes(surfaces, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return;
  const mesh = stripMesh(surfaces, G.Upper);
  const heads = mesh.shells.filter((s) =>
    s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  );
  const [head] = heads;
  if (
    heads.length !== 1 ||
    !head.triangles.some((t) => mesh.materialByTriangle[t] === M.Helmet)
  )
    return;
  const { height, lower } = galleryBounds(surfaces);
  const contacts = new ShellContacts(mesh);
  const inner = (s: Shell) => (sign < 0 ? -s.hi[0] : s.lo[0]);
  const edge = sign < 0 ? -head.lo[0] : head.hi[0];
  const candidates = mesh.shells.flatMap((shaft) => {
    const { id, lo, hi } = shaft;
    const piece = { kind: 'shell' as const, shell: id, lo, hi };
    if (
      inner(shaft) <= edge ||
      lo[2] <= lower.hi[2] ||
      hi[2] >= eye.lo[2] ||
      !barrelShape(piece, height) ||
      span(shaft, 1) < 2 * span(shaft, 2)
    )
      return [];
    const c = supported(mesh, piece, 1, height, true);
    if (c?.support === undefined) return [];
    const socket = mesh.shells[c.support];
    if (
      inner(socket) <= edge ||
      !([0, 2] as const).every(
        (i) => lo[i] > socket.lo[i] && hi[i] < socket.hi[i],
      )
    )
      return [];
    const touch = contacts.neighbors(id),
      back = contacts.neighbors(socket.id);
    const trunk = touch.find((t) => t !== socket.id);
    if (
      trunk === undefined ||
      trunk === head.id ||
      touch.length !== 2 ||
      !touch.includes(socket.id) ||
      back.length !== 2 ||
      !back.includes(trunk) ||
      !back.includes(id) ||
      inner(mesh.shells[trunk]) >= 0 ||
      !contacts.neighbors(head.id).includes(trunk)
    )
      return [];
    const hit = frontFace(mesh, undefined, c.center[0], c.center[2], 1);
    const depth = hi[1] - hit.depth;
    if (
      hit.shell !== id ||
      depth < c.width * 0.1 ||
      depth > c.width * 0.3 ||
      hit.depth <= c.center[1]
    )
      return [];
    return [{ c, socket, shaft, trunk, depth }];
  });
  if (candidates.length !== 2) return;
  const [low, high] = candidates.sort((a, b) => a.c.center[2] - b.c.center[2]);
  const w = low.c.width;
  if (
    low.trunk !== high.trunk ||
    low.socket === high.socket ||
    low.socket.hi[2] >= high.socket.lo[2] ||
    low.c.reach <= high.c.reach ||
    Math.abs(low.c.center[0] - high.c.center[0]) > w / 3 ||
    Math.abs(low.depth - high.depth) > w * 0.045 ||
    [0, 1, 2].some(
      (i) => Math.abs(span(low.shaft, i) - span(high.shaft, i)) > w * 0.025,
    ) ||
    low.shaft.triangles.some((t) => mesh.protectedFaces.has(t))
  )
    return;
  return { mesh, head, low, high, sign, source };
}
type Pair = NonNullable<ReturnType<typeof sockets>>;

/** Only the small corner of the paint rectangle can touch the candidate.
 * Glass, glints, broad markings and the actual head always stay protected.
 * This view is local to the two shaft measurements and the exact edit. */
function stripeView({ source, mesh, high, sign }: Pair) {
  const mask = groupBounds(
    source.surfaces.filter((s) => s.material === M.Helmet),
    G.Upper,
  );
  const edge = sign < 0 ? mask.lo[0] : mask.hi[0];
  const stripe = high.shaft.triangles.filter((t) => mesh.protectedFaces.has(t));
  if (!stripe.length) return;
  const protectedFaces = new Set(mesh.protectedFaces);
  for (const t of stripe) {
    if (mesh.materialByTriangle[t] !== M.Helmet) return;
    for (let k = 0; k < 3; k++) {
      const v = mesh.indices[3 * t + k] * 3;
      if (
        Math.abs(mesh.positions[v] - edge) > high.c.width * 0.015 ||
        mesh.positions[v + 2] - mask.lo[2] > high.c.width * 0.05
      )
        return;
    }
    protectedFaces.delete(t);
  }
  return { ...mesh, protectedFaces };
}

/** Compare actual transverse slices on both sides of the collar. The
 * board bevel is worn down, so its center line can corroborate a studio
 * muzzle but cannot by itself identify a replacement seat. */
function profile(mesh: IStripMesh, c: ICandidate) {
  const faces = barrelFaces(mesh, c, 1);
  const x = new Vector3(1, 0, 0),
    y = new Vector3(0, 1, 0),
    z = new Vector3(0, 0, 1);
  const cuts = [];
  for (const fraction of [0.05, 0.15, 0.3, 0.5, 0.8]) {
    const depth = c.hi[1] - fraction * (c.hi[1] - c.lo[1]);
    const s = section(faces, y, depth, x, z);
    if (
      !s ||
      Math.hypot(s.x - c.center[0], s.z - c.center[2]) > c.width * 0.035
    )
      return;
    cuts.push({ ...s, depth });
  }
  const [front, , middle, , back] = cuts;
  if (front.width >= middle.width || back.height >= middle.height) return;
  const tip = new Vector3(front.x, front.depth, front.z);
  const forward = tip
    .clone()
    .sub(new Vector3(back.x, back.depth, back.z))
    .normalize();
  if (forward.y < 0.999) return;
  tip.addScaledVector(forward, (c.hi[1] - tip.y) / forward.y);
  const up = z.projectOnPlane(forward).normalize(),
    right = forward.clone().cross(up);
  const axis = seatedBarrel(
    mesh,
    c,
    faces,
    { middle: tip, forward, up, right, width: c.width, height: c.height },
    tip,
  );
  if (axis) return { cuts, axis };
}

function measured(pair: Pair, location: L, firstLow: boolean, studio: boolean) {
  const mesh = stripeView(pair);
  if (!mesh) return;
  const a = profile(mesh, pair.low.c),
    b = profile(mesh, pair.high.c);
  const w = pair.low.c.width;
  if (
    !a ||
    !b ||
    a.cuts.some(
      (s, i) =>
        Math.max(
          Math.abs(s.width - b.cuts[i].width),
          Math.abs(s.height - b.cuts[i].height),
        ) >
        w * (studio ? 0.02 : 0.09),
    )
  )
    return;
  const roots: IRemoval[] = [];
  for (const [i, { c, shaft }] of [pair.low, pair.high].entries()) {
    const axis = barrelAxis(mesh, c, 1);
    if (studio && !axis) return;
    roots.push({
      kind: 'shell',
      location,
      rear: false,
      center: c.center,
      width: c.width,
      height: c.height,
      reach: c.reach,
      ...(axis ? { axis } : { supportAxis: i ? b.axis : a.axis }),
      ...(firstLow === (i === 0) ? { stockSocketOrder: 1 as const } : {}),
      removedTriangles: shaft.triangles.length,
      capTriangles: 0,
    });
  }
  return { pair, mesh, roots };
}

/** Only after two independent studio bores and their board counterparts
 * agree, drop the exact shafts. No artist triangles become a weapon piece. */
function finish(
  { pair, mesh, roots }: NonNullable<ReturnType<typeof measured>>,
  geometry: IGalleryGeometry,
  confirmed: boolean,
) {
  const { low, high, source, sign } = pair;
  const edits = new StripEdits(mesh);
  if (!edits.remove([...low.shaft.triangles, ...high.shaft.triangles])) return;
  const surfaces = edits.apply(source.surfaces);
  const bare = stripMesh(surfaces, G.Upper);
  const sleeves = bare.shells.filter((s) =>
    roots.some((r) => backs(bare, s, r)),
  );
  if (sleeves.length !== 2) return;
  const plan = galleryCutPlan(surfaces, geometry);
  const head = plan.refined.find((c) => c.section === S.HEAD);
  const section = sign < 0 ? S.LEFT_TORSO : S.RIGHT_TORSO;
  const side = plan.refined.find((c) => c.section === section);
  if (
    !side ||
    side.plane.normal[0] !== sign ||
    !head?.bounds ||
    !head.clipBounds ||
    head.plane.normal[2] !== 1
  )
    return;
  const bounds = envelope(sleeves);
  const inner = sign < 0 ? bounds.hi[0] : bounds.lo[0];
  const edge = (inner + (sign < 0 ? pair.head.lo[0] : pair.head.hi[0])) / 2;
  const { lo, hi } = head.bounds;
  const nose: ISectionCut = {
    ...head,
    bounds:
      sign < 0
        ? { lo: [edge, lo[1], lo[2]], hi }
        : { lo, hi: [edge, hi[1], hi[2]] },
  };
  const cut: ISectionCut = {
    group: G.Upper,
    section,
    mode: Mode.REMOVE_SHELLS,
    bounds,
    plane: { point: [inner, 0, 0], normal: side.plane.normal },
  };
  const refined = [...plan.refined.map((c) => (c === head ? nose : c)), cut];
  const check = createSectionGeometryCheck(surfaces);
  if (
    !selectsExactly(surfaces, bare, cut, sleeves) ||
    check(nose).length ||
    check(cut).length ||
    !closedCascade(surfaces, refined, side, geometry.configuration)
  )
    return;
  return {
    strip: {
      surfaces,
      removals: [...source.removals, ...roots],
      warnings: confirmed
        ? []
        : ['source-helmet-paint:' + roots[0].location + ':shaft'],
    },
    plan: { seed: plan.seed, refined },
  };
}

export function pairedChestShafts(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
):
  | { high: IStripResult; low: IStripResult; studio: Plan; board: Plan }
  | undefined {
  if (
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    status.issues ||
    status.weapons.length !== 3 ||
    status.weapons.some(
      (w) =>
        w.isRearMounted !== false || parseStyle(w.style).family !== 'laser',
    )
  )
    return;
  const opposite = high.removals[0];
  if (
    !opposite?.axis ||
    opposite.rear ||
    !low.removals[0] ||
    !pairedBarrel(low.removals[0], opposite)
  )
    return;
  const location =
    opposite.location === L.RIGHT_TORSO ? L.LEFT_TORSO : L.RIGHT_TORSO;
  const guns = status.weapons
    .filter((w) => w.location === location)
    .map((w) => parseStyle(w.style));
  const missing = removalShortfall({ location, rear: false }, 0, 2);
  if (
    (opposite.location !== L.LEFT_TORSO &&
      opposite.location !== L.RIGHT_TORSO) ||
    !status.weapons.some((w) => w.location === opposite.location) ||
    guns.length !== 2 ||
    guns[0].size === guns[1].size ||
    guns[0].variant !== guns[1].variant ||
    [high, low].some(
      (s) =>
        s.removals.length !== 1 ||
        s.warnings.length !== 1 ||
        s.warnings[0] !== missing,
    )
  )
    return;
  const sign = location === L.LEFT_TORSO ? -1 : 1;
  const firstLow = guns[0].size > guns[1].size;
  const a = sockets(high, sign),
    b = a && sockets(low, sign);
  if (!a || !b) return;
  const studio = measured(a, location, firstLow, true),
    board = studio && measured(b, location, firstLow, false);
  if (
    !studio ||
    !board ||
    studio.roots.some((r, i) => !pairedBarrel(board.roots[i], r))
  )
    return;
  // Compare the original protected faces, before the local stripe exception.
  // Keep both warnings when either mesh lacks an intact, matching copy.
  const confirmed =
    matchesShaftTwin(a.mesh, a.high.shaft, a.low.shaft, true) &&
    matchesShaftTwin(b.mesh, b.high.shaft, b.low.shaft, false);
  const first = finish(studio, geometry, confirmed),
    second = first && finish(board, geometry, confirmed);
  if (first && second)
    return {
      high: first.strip,
      low: second.strip,
      studio: first.plan,
      board: second.plan,
    };
}
