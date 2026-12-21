/**
 * A quad can carry a fixed gun under its visor and a matching pair on the
 * moving turret. Measure the lower bore independently at both detail levels.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointFacing,
  HEEL_INSET,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import {
  barrelAxis,
  barrelFaces,
  section,
  type IBarrelAxis,
} from './barrelAxis';
import { pairedBarrel } from './barrels';
import {
  barrelShape,
  frontFace,
  removalShortfall,
  supported,
} from './stripCandidates';
import { galleryBounds, galleryEyes, stripMesh, StripEdits } from './stripMesh';
import { attachedOnlyTo } from './stripShellGeometry';

const front = { location: L.CENTER_TORSO, rear: false } as const;
const shortfall = removalShortfall(front, 0, 1);
const sides = [L.LEFT_TORSO, L.RIGHT_TORSO];

function inspect({ surfaces, removals, warnings }: IStripResult) {
  if (warnings.length !== 1 || warnings[0] !== shortfall) return;
  const siblings = removals.filter((r) => !r.rear);
  if (
    siblings.length !== 2 ||
    !sides.every((location) =>
      siblings.some(
        (r) => r.location === location && r.kind === 'shell' && r.axis,
      ),
    )
  )
    return;
  const { eye, headGroup } = galleryEyes(surfaces, G.Upper);
  if (!eye.has || headGroup !== G.Lower || eye.lo[0] >= 0 || eye.hi[0] <= 0)
    return;
  const { height } = galleryBounds(surfaces);
  const mesh = stripMesh(surfaces, G.Lower);
  const hulls = mesh.shells.filter((s) =>
    s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  );
  if (hulls.length !== 1) return;
  const [hull] = hulls;
  // Require just one independently exposed barrel. The intact wider collar
  // and barrel must each be attached to the same visor-bearing casting.
  const choices = mesh.shells.flatMap(({ id, lo, hi }) => {
    const p = { kind: 'shell' as const, shell: id, lo, hi };
    if (
      lo[0] >= 0 ||
      hi[0] <= 0 ||
      hi[2] >= eye.lo[2] ||
      lo[1] <= 0 ||
      !barrelShape(p, height)
    )
      return [];
    const fit = supported(mesh, p, 1, height);
    return fit ? [fit] : [];
  });
  if (choices.length !== 1) return;
  const [gun] = choices;
  if (gun.support === undefined || gun.support === hull.id) return;
  const barrel = mesh.shells[gun.shell],
    collar = mesh.shells[gun.support];
  if (
    ![0, 2].every(
      (i) => collar.lo[i] < gun.lo[i] && collar.hi[i] > gun.hi[i],
    ) ||
    collar.triangles.some((t) => mesh.protectedFaces.has(t)) ||
    !attachedOnlyTo(mesh, barrel, [hull.id, collar.id]) ||
    !attachedOnlyTo(mesh, collar, [hull.id, barrel.id])
  )
    return;
  const axis = barrelAxis(mesh, gun, 1);
  if (!axis) return;
  const { width, height: h, frame, reach } = axis;
  const tolerance = Math.min(width, h) * 0.1;
  if (
    reach <= 2 * Math.max(width, h) ||
    siblings.some(
      ({ axis: other }) =>
        !other ||
        Math.max(
          Math.abs(other.width - width),
          Math.abs(other.height - h),
          Math.abs(other.reach - reach),
        ) > tolerance,
    )
  )
    return;
  const [x, , z] = frame.origin;
  const center = applyFrame(frame, [0, -reach, 0]);
  const backing = frontFace(mesh, gun, center[0], center[2], 1);
  if (
    frontFace(mesh, undefined, x, z, 1).shell !== barrel.id ||
    backing.shell !== collar.id ||
    Math.abs(backing.depth - center[1]) > tolerance ||
    Math.max(Math.abs(x), Math.abs(center[0])) > tolerance
  )
    return;
  const edit = new StripEdits(mesh);
  if (!edit.remove(barrel.triangles)) return;
  const root: IRemoval = {
    ...front,
    kind: 'shell',
    center,
    width,
    height: h,
    reach: gun.reach,
    axis,
    removedTriangles: barrel.triangles.length,
    capTriangles: 0,
  };
  return {
    root,
    strip: {
      surfaces: edit.apply(surfaces),
      removals: [...removals, root],
      warnings: [],
    },
  };
}

export function pairedHullBarrel(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): { high: IStripResult; low: IStripResult; axis: IBarrelAxis } | undefined {
  if (geometry.configuration !== C.QUAD || geometry.rigid || status.issues)
    return;
  const guns = status.weapons.filter((w) => !w.isRearMounted);
  if (
    guns.length !== 3 ||
    parseStyle(guns[0].style).family !== 'ppc' ||
    ![...sides, L.CENTER_TORSO].every((location) =>
      guns.some((w) => w.location === location && w.style === guns[0].style),
    )
  )
    return;
  const a = inspect(high),
    b = a && inspect(low);
  if (!a || !b) return;
  const axis = pairedBarrel(b.root, a.root);
  if (axis) return { high: a.strip, low: b.strip, axis };
}

/** A simplified lip can keep only one side of its rim. Corroborate the
 * studio muzzle from three cross sections of the original board barrel,
 * keeping its measured direction and depth. Neither gun supplies the
 * other's firing angle. Keep both original measurements in the audit. */
export function confirmTurretAxis(
  board: IRemoval,
  studio: IRemoval,
  pairs: ReadonlyMap<IRemoval, IRemoval>,
  original: IStripResult['surfaces'],
  stripped: IStripResult['surfaces'],
): IBarrelAxis | undefined {
  const a = studio.axis,
    b = board.axis;
  if (
    !a ||
    !b ||
    board.rear ||
    !sides.includes(board.location) ||
    pairs.get(board) !== studio
  )
    return;
  const opposite = [...pairs].find(
    ([p]) =>
      !p.rear && sides.includes(p.location) && p.location !== board.location,
  );
  if (!opposite) return;
  const peer = pairedBarrel(...opposite);
  if (
    !peer ||
    a.frame.origin.some(
      (v, i) =>
        Math.abs(v - (i ? 1 : -1) * peer.frame.origin[i]) > 0.01 * a.width,
    )
  )
    return;
  const mesh = stripMesh(original, G.Upper);
  const matches = mesh.shells.filter(
    (s) =>
      s.triangles.length === board.removedTriangles &&
      [0, 2].every((i) => (s.lo[i] + s.hi[i]) / 2 === board.center[i]),
  );
  if (matches.length !== 1) return;
  const faces = barrelFaces(mesh, { kind: 'shell', shell: matches[0].id }, 1);
  const tip = new Vector3(...b.frame.origin);
  const forward = new Vector3(...b.frame.forward);
  const up = new Vector3(...b.frame.up);
  const right = forward.clone().cross(up);
  for (const t of [0.1, 0.5, 0.9]) {
    const cut = section(
      faces,
      forward,
      tip.dot(forward) - b.reach * t,
      right,
      up,
    );
    if (!cut) return;
    const origin = tip
      .clone()
      .addScaledVector(right, cut.x - tip.dot(right))
      .addScaledVector(up, cut.z - tip.dot(up))
      .toArray();
    const axis = {
      ...b,
      frame: { ...b.frame, origin },
      width: cut.width,
      height: cut.height,
    };
    if (!pairedBarrel({ ...board, axis }, studio)) return;
  }
  // The remaining lip must lie in the studio muzzle plane, and the
  // stripped armor must still support the full measured reach.
  const end = new Vector3(...a.frame.origin),
    aim = new Vector3(...a.frame.forward);
  let count = 0;
  for (const p of new Set(faces.flat())) {
    const delta = p.clone().sub(end);
    const d = delta.dot(aim);
    if (d > a.width * 0.01) return;
    if (d < -a.width * 0.01) continue;
    const radius = delta.cross(aim).length();
    if (radius < a.width * 0.25 || radius > a.width * 0.45) return;
    count++;
  }
  if (count < 3) return;
  const [x, y, z] = applyFrame(a.frame, [0, -a.reach, 0]);
  const rest = stripMesh(stripped, G.Upper);
  const hit = frontFace(rest, undefined, x, z, 1);
  if (
    hit.triangle !== undefined &&
    !rest.protectedFaces.has(hit.triangle) &&
    Math.abs(hit.depth - y) < a.width * 0.01
  )
    return a;
}

/** Override the turret sample only for this measured collar. The normal
 * barrel registration then sets the stock dimensions, tilt and exposure. */
export function placeHullBarrel(
  seats: readonly ISeatHardpoint[],
  axis?: IBarrelAxis,
): readonly ISeatHardpoint[] {
  if (!axis) return seats;
  return seats.map((seat) => {
    if (
      seat.location !== L.CENTER_TORSO ||
      seat.facing !== HardpointFacing.FRONT
    )
      return seat;
    const scale = seat.anchor.rest.scale;
    const origin = applyFrame(axis.frame, [
      0,
      -axis.reach - HEEL_INSET * scale,
      0,
    ]);
    return {
      ...seat,
      group: G.Lower,
      anchor: { ...seat.anchor, rest: { ...axis.frame, origin, scale } },
    };
  });
}
