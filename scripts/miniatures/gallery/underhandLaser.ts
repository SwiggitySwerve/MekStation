/**
 * A separate pulse laser can run under a closed fist. One knuckle may
 * project like an insert. Verify the sleeve, lens and backing independently
 * on the two prints before cutting either. Keep the hand intact.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';
import { Triangle, Vector3 } from 'three';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IArmStrips } from './armBatteryProof';
import type { IClusterFit, IClusterInput } from './armClusters';
import type { IStripMesh } from './stripMesh';
import type { IRemoval, IStripResult } from './types';

import { armBacking, armWall } from './armShaft';
import { barrelFaces, section, type Face } from './barrelAxis';
import { pairedBarrel } from './barrels';
import { stripGalleryWeapons } from './strip';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Shell = IStripMesh['shells'][number];
interface IOptic {
  readonly center: Vector3;
  readonly radius: number;
  readonly forward: Vector3;
  readonly up: Vector3;
  readonly width: number;
}

/** The four rolled sides of the sleeve fix its orientation. The sphere
 * supplies the center and apex, never an arbitrary firing direction. */
function observe(
  mesh: IStripMesh,
  lens: Shell,
  tube: Shell,
  expected?: IOptic,
): IOptic | undefined {
  const piece = (s: Shell) =>
    barrelFaces(mesh, { kind: 'shell', shell: s.id }, 1);
  const faces = piece(tube);
  const measured = armWall(faces, (v, n) => v.y > 0.95 * n);
  if (!measured || (expected && measured.distanceTo(expected.forward) > 0.002))
    return;
  // Once the reduced sleeve agrees, use the same orientation on both.
  // Re-intersect each wrist independently to find the backing depth.
  const forward = expected?.forward ?? measured;
  const panels = faces
    .map((f) => new Triangle(...f))
    .sort((a, b) => b.getArea() - a.getArea());
  const top = panels
    .map((t) => t.getNormal(new Vector3()))
    .find((n) => n.z > 0.9);
  if (!top) return;
  const up = expected?.up ?? top.projectOnPlane(forward).normalize();
  const right = forward.clone().cross(up);
  if (
    !panels.some(
      (t) => Math.abs(t.getNormal(new Vector3()).dot(right)) > 0.99999,
    )
  )
    return;
  const center =
    expected?.center ??
    new Vector3(...lens.lo).lerp(new Vector3(...lens.hi), 0.5);
  const radial = piece(lens)
    .flat()
    .map((p) => p.distanceTo(center));
  const radius = expected?.radius ?? Math.max(...radial);
  if (
    !(radius > 0 && Number.isFinite(radius)) ||
    radial.some(
      (r) => Math.abs(r - radius) > radius * (expected ? 0.12 : 0.001),
    )
  )
    return;
  const depths = faces.flat().map((p) => p.clone().sub(center).dot(forward));
  const start = Math.min(...depths),
    end = Math.max(...depths);
  if (
    Math.abs(end - radius) > 0.025 * radius ||
    start > -6 * radius ||
    start < -8 * radius
  )
    return;
  const width = sideWidth(
    faces,
    center,
    forward,
    right,
    up,
    radius,
    expected?.width,
  );
  if (width) return { center, radius, forward, up, width };
}

function sideWidth(
  faces: readonly Face[],
  center: Vector3,
  forward: Vector3,
  right: Vector3,
  up: Vector3,
  radius: number,
  prior?: number,
) {
  let width = prior;
  for (const k of [1, 3, 5]) {
    const s = section(
      faces,
      forward,
      center.dot(forward) - k * radius,
      right,
      up,
    );
    if (!s) return;
    width ??= s.width;
    const tolerance = width * (prior ? 0.06 : 0.002);
    if (
      !(width > 2.1 * radius && width < 2.4 * radius) ||
      Math.abs(s.width - width) > tolerance ||
      Math.abs(s.height - width) > tolerance ||
      Math.hypot(s.x - center.dot(right), s.z - center.dot(up)) > tolerance
    )
      return;
  }
  return width;
}

function removeOptic(
  strip: IStripResult,
  knuckle: IRemoval,
  expected?: IOptic,
) {
  const { surfaces } = strip;
  const mesh = stripMesh(surfaces, G.Upper);
  const contacts = new ShellContacts(mesh);
  const candidates = mesh.shells.flatMap((lens) => {
    if (
      lens.lo[0] < 0 ||
      lens.lo[1] <= knuckle.center[1] ||
      lens.hi[2] >= knuckle.center[2] ||
      lens.triangles.some((t) => mesh.materialByTriangle[t] !== M.Weapon)
    )
      return [];
    const neighbors = contacts.neighbors(lens.id);
    if (neighbors.length !== 1) return [];
    const tube = mesh.shells[neighbors[0]];
    if (
      span(tube, 1) < 3 * span(lens, 1) ||
      tube.hi[2] >= knuckle.center[2] ||
      tube.triangles.some((t) => mesh.materialByTriangle[t] !== M.Weapon)
    )
      return [];
    const supports = contacts.neighbors(tube.id).filter((id) => id !== lens.id);
    if (
      !supports.length ||
      supports.some((id) => mesh.shells[id].hi[1] >= knuckle.center[1])
    )
      return [];
    const fit = observe(mesh, lens, tube, expected);
    return fit ? [{ fit, lens, tube }] : [];
  });
  if (candidates.length !== 1) return;
  const [{ fit, lens, tube }] = candidates;
  const edits = new StripEdits(mesh);
  const triangles = [...lens.triangles, ...tube.triangles];
  if (!edits.remove(triangles)) return;
  const bare = edits.apply(surfaces);
  const { width, center, forward, up, radius } = fit;
  const frame = {
    origin: center.clone().addScaledVector(forward, radius).toArray(),
    forward: forward.toArray(),
    up: up.toArray(),
    scale: 1,
  };
  const reach = armBacking(bare, { frame, width, height: width });
  if (!reach || reach < width * 3 || reach > width * 3.5) return;
  const root: IRemoval = {
    location: L.RIGHT_ARM,
    rear: false,
    kind: 'shell',
    center: applyFrame(frame, [0, -reach, 0]),
    width,
    height: width,
    reach,
    axis: { frame, width, height: width, reach },
    removedTriangles: triangles.length,
    capTriangles: 0,
  };
  return {
    fit,
    root,
    result: { ...strip, surfaces: bare, removals: [...strip.removals, root] },
  };
}

export function pairedUnderhandLaser(
  base: IArmStrips,
  input: IClusterInput,
): IClusterFit | undefined {
  const { geometry, roster, status, studio, board } = input;
  if (
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    status.issues ||
    status.weapons.length !== 2 ||
    status.weapons.some((w) => w.isRearMounted !== false) ||
    !status.weapons.some(
      (w) => w.location === L.LEFT_ARM && w.style === 'ppc.er.s2',
    ) ||
    !status.weapons.some(
      (w) => w.location === L.RIGHT_ARM && w.style === 'pulse.s3',
    )
  )
    return;
  const other = roster.loadout.filter((w) => w.location !== L.RIGHT_ARM);
  const read = (
    source: IStripResult['surfaces'],
    strip: IStripResult,
    expected?: IOptic,
  ) => {
    const knuckle = strip.removals.find((r) => r.location === L.RIGHT_ARM);
    if (
      strip.warnings.length ||
      strip.removals.length !== 2 ||
      knuckle?.kind !== 'shell' ||
      knuckle.axis ||
      knuckle.rear
    )
      return;
    const left = stripGalleryWeapons(source, geometry, other);
    if (
      left.warnings.length ||
      left.removals.length !== 1 ||
      !isDeepStrictEqual(
        left.removals[0],
        strip.removals.find((r) => r.location === L.LEFT_ARM),
      )
    )
      return;
    return removeOptic(left, knuckle, expected);
  };
  const high = read(studio, base.high);
  if (!high) return;
  const scale = galleryBounds(board).height / galleryBounds(studio).height;
  if (Math.abs(1 - scale) > 0.01) return;
  const { fit } = high;
  const low = read(board, base.low, {
    ...fit,
    center: fit.center.clone().multiplyScalar(scale),
    radius: fit.radius * scale,
    width: fit.width * scale,
  });
  if (!low || !pairedBarrel(low.root, high.root)) return;
  return {
    high: high.result,
    low: low.result,
    boardAxes: new Map([[low.root, low.root.axis!]]),
  };
}
