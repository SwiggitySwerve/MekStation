/**
 * Two long two-tube inserts sit flush with separate roof housings. The
 * opposing carrier takes a matched pair of shorter laser plugs. Inspect
 * each housing and its attachment on both prints before removing anything.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IStripMesh } from './stripMesh';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { barrelAxis } from './barrelAxis';
import { launcherOutline } from './launcherOutline';
import { pairedBoardSocket } from './pods';
import { printedShell } from './printedInsert';
import { pairedRemovals } from './registration';
import { distance } from './seats';
import {
  backs,
  barrelShape,
  frontFace,
  removalShortfall,
  supported,
} from './stripCandidates';
import { galleryBounds, galleryEyes, stripMesh, StripEdits } from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Shell = IStripMesh['shells'][number];

const expected = [
  removalShortfall({ location: L.LEFT_TORSO, rear: false }, 1, 2),
  removalShortfall({ location: L.RIGHT_TORSO, rear: false, openings: 2 }, 0, 2),
  removalShortfall({ location: L.CENTER_TORSO, rear: false }, 0, 1),
];

function insert(mesh: IStripMesh, part: Shell, height: number, location: L) {
  const { id, lo, hi, triangles } = part;
  if (triangles.some((f) => mesh.protectedFaces.has(f))) return;
  const piece = { kind: 'shell' as const, shell: id, lo, hi };
  const missile = location === L.RIGHT_TORSO;
  const fit = supported(mesh, piece, 1, height, missile);
  if (!fit || fit.support === undefined) return;
  const { center, width, reach } = fit;
  const [x, , z] = center;
  const tip = frontFace(mesh, undefined, x, z, 1);
  if (tip.shell !== id || tip.depth <= center[1]) return;
  const holder = mesh.shells[fit.support];
  const root: IRemoval = {
    kind: 'shell',
    location,
    rear: false,
    center,
    width,
    height: fit.height,
    reach,
    removedTriangles: triangles.length,
    capTriangles: 0,
  };
  if (!missile) {
    if (!barrelShape(piece, height)) return;
    const axis = barrelAxis(mesh, fit, 1);
    if (!axis || axis.frame.forward[1] < 0.99) return;
    return { root: { ...root, axis }, holder, part };
  }
  if (
    span(part, 1) <= 2 * width ||
    reach > fit.height / 2 ||
    ![0, 2].every((k) => holder.lo[k] < lo[k] && holder.hi[k] > hi[k])
  )
    return;
  const face = launcherOutline(mesh, id, 1, 2);
  if (
    face?.wells?.length !== 2 ||
    face.ramp ||
    face.projected ||
    face.frame.forward[1] < 0.99
  )
    return;
  const shell = printedShell(mesh, id, face);
  for (const w of face.wells) {
    const [u, y, v] = applyFrame(face.frame, [w.x, 0, w.z]);
    const floor = frontFace(mesh, undefined, u, v, 1),
      back = frontFace(mesh, piece, u, v, 1);
    if (
      !shell.open(w) ||
      floor.shell !== id ||
      back.shell !== holder.id ||
      back.triangle === undefined ||
      mesh.protectedFaces.has(back.triangle) ||
      Math.abs(back.depth - center[1]) > 0.01 * reach ||
      floor.depth <= back.depth ||
      y - floor.depth < reach * 0.8
    )
      return;
  }
  return { root: { ...root, face, openings: 2 }, holder, part };
}

function measure(input: IStripResult): IStripResult | undefined {
  const { surfaces, removals, warnings } = input;
  const laser = removals.find((r) => r.location === L.LEFT_TORSO);
  if (
    removals.length !== 2 ||
    !laser?.axis ||
    !removals.some((r) => r.location === L.RIGHT_ARM && r.axis) ||
    warnings.length !== expected.length ||
    !expected.every((w) => warnings.includes(w))
  )
    return;
  const mesh = stripMesh(surfaces, G.Upper);
  const { height } = galleryBounds(surfaces);
  const { eye, headGroup } = galleryEyes(surfaces, G.Upper);
  if (!eye.has || headGroup !== G.Upper || laser.center[2] < eye.hi[2]) return;
  const housing = mesh.shells.find((s) => backs(mesh, s, laser));
  if (!housing || housing.lo[2] <= eye.hi[2] || housing.hi[0] >= 0) return;
  const contacts = new ShellContacts(mesh);
  function region({ lo, hi }: Shell) {
    if (lo[2] > eye.hi[2] && hi[1] < eye.lo[1]) {
      if (lo[0] > 0) return L.RIGHT_TORSO;
      if (hi[0] < 0) return L.LEFT_TORSO;
    }
    if (lo[0] < 0 && hi[0] > 0 && hi[2] < eye.lo[2] && hi[1] > eye.hi[1])
      return L.CENTER_TORSO;
  }
  const slots = mesh.shells.flatMap((s) => {
    const location = region(s);
    if (!location || s.id === housing.id) return [];
    const fit = insert(mesh, s, height, location);
    if (
      !fit ||
      contacts.neighbors(s.id).length !== 1 ||
      contacts.neighbors(s.id)[0] !== fit.holder.id
    )
      return [];
    return [fit];
  });
  const racks = slots.filter((s) => s.root.location === L.RIGHT_TORSO);
  const left = slots.find((s) => s.root.location === L.LEFT_TORSO),
    chin = slots.find((s) => s.root.location === L.CENTER_TORSO);
  if (
    slots.length !== 4 ||
    racks.length !== 2 ||
    !left ||
    !chin ||
    left.holder !== housing ||
    new Set(racks.map((s) => s.holder)).size !== 2
  )
    return;
  const hull = chin.holder;
  if (
    hull.lo[0] >= 0 ||
    hull.hi[0] <= 0 ||
    !hull.triangles.some((f) => mesh.protectedFaces.has(f))
  )
    return;
  for (const slot of [left, ...racks]) {
    const neighbors = contacts.neighbors(slot.holder.id);
    if (
      neighbors.length !== 2 ||
      !neighbors.includes(hull.id) ||
      !neighbors.includes(slot.part.id) ||
      slot.holder.lo[2] <= eye.hi[2] ||
      slot.holder.hi[1] >= eye.lo[1] ||
      slot.holder.triangles.some((f) => mesh.protectedFaces.has(f))
    )
      return;
  }
  const tolerance = 0.01 * laser.height;
  if (
    left.root.center[0] <= laser.center[0] + laser.width ||
    Math.hypot(
      left.root.center[1] - laser.center[1],
      left.root.center[2] - laser.center[2],
    ) > tolerance ||
    Math.abs(left.root.width - laser.width) > tolerance ||
    Math.abs(left.root.reach! - laser.reach!) > tolerance ||
    Math.abs(chin.root.width - laser.width) > tolerance ||
    Math.abs(racks[0].root.width - racks[1].root.width) > tolerance ||
    Math.abs(racks[0].root.height - racks[1].root.height) > tolerance ||
    Math.abs(racks[0].root.reach! - racks[1].root.reach!) > tolerance
  )
    return;
  const edits = new StripEdits(mesh);
  if (!edits.remove(slots.flatMap((s) => s.part.triangles))) return;
  return {
    surfaces: edits.apply(surfaces),
    removals: [...removals, ...slots.map((s) => s.root)],
    warnings: [],
  };
}

export function pairedRoofPairs(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): { high: IStripResult; low: IStripResult } | undefined {
  const { weapons } = status;
  if (
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    status.issues ||
    weapons.length !== 6 ||
    weapons.some((w) => w.isRearMounted !== false)
  )
    return;
  const at = (where: L) => weapons.filter((w) => w.location === where);
  const laser = at(L.LEFT_TORSO),
    racks = at(L.RIGHT_TORSO);
  if (
    at(L.CENTER_TORSO).length !== 1 ||
    at(L.RIGHT_ARM).length !== 1 ||
    laser.length !== 2 ||
    laser[0].style !== laser[1].style ||
    racks.length !== 2 ||
    racks[0].style !== racks[1].style ||
    !isLauncherStyle(racks[0].style) ||
    launcherOpenings(racks[0].style) !== 2 ||
    [...laser, ...at(L.CENTER_TORSO)].some(
      (w) => parseStyle(w.style).family !== 'laser',
    )
  )
    return;
  const a = measure(high),
    b = a && measure(low);
  if (!a || !b) return;
  const pairs = pairedRemovals(a.removals, b.removals);
  if (pairs.size !== weapons.length) return;
  for (const [board, studio] of pairs) {
    if (studio.face && pairedBoardSocket(board, studio).face !== studio.face)
      return;
    if (
      studio.axis &&
      (!board.axis ||
        distance(board.axis.frame.origin, studio.axis.frame.origin) >
          0.1 * studio.width)
    )
      return;
  }
  return { high: a, low: b };
}
