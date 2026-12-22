/**
 * Corroborate the narrow shafts of a rigid quad's four AP Gauss rifles.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import {
  barrelFaces,
  seatedBarrel,
  section,
  type Face,
  type IBarrelAxis,
} from './barrelAxis';
import { pairedBarrel, pairedEnvelope } from './barrels';
import { coversCircle } from './barrelSections';
import { printedPart } from './printedInsert';
import { supported, type ICandidate } from './stripCandidates';
import { galleryBounds, stripMesh, type IStripMesh } from './stripMesh';

type Body = IStripResult['surfaces'];

interface IGun {
  readonly mesh: IStripMesh;
  readonly gun: ICandidate;
  readonly faces: readonly Face[];
  readonly points: readonly Vector3[];
}

function inspect(source: Body) {
  const mesh = stripMesh(source, G.Lower);
  const { height } = galleryBounds(source);
  return (root: IRemoval): IGun | undefined => {
    const part = printedPart(mesh, root);
    if (!part) return;
    const { id, lo, hi } = part;
    const gun = supported(
      mesh,
      { kind: 'shell', shell: id, lo, hi },
      1,
      height,
    );
    if (
      !gun ||
      gun.width !== root.width ||
      gun.height !== root.height ||
      gun.center[1] !== root.center[1] ||
      gun.reach !== root.reach
    )
      return;
    const faces = barrelFaces(mesh, gun, 1);
    if (faces.length !== root.removedTriangles) return;
    return { mesh, gun, faces, points: [...new Set(faces.flat())] };
  };
}

/** Reduction removes ribs on either side of the shaft. Require original
 * vertices encircling this gun's heel, shaft and nose on the board mesh.
 * Register in shell-local coordinates because conversion normalizes each
 * level to its own height. Use the matches only to establish identity. */
function sameGun(high: IGun, low: IGun) {
  const a = high.gun,
    b = low.gun;
  const scale = b.width / a.width;
  const offset = new Vector3(...b.center).addScaledVector(
    new Vector3(...a.center),
    -scale,
  );
  offset.y = b.hi[1] - a.hi[1] * scale;
  const refs = high.points.map((p) =>
    p.clone().multiplyScalar(scale).add(offset),
  );
  const bands: number[][] = [[], [], []];
  let tip = false;
  for (const p of low.points) {
    if (!refs.some((q) => p.distanceTo(q) < b.width * 0.002)) continue;
    const d = (b.hi[1] - p.y) / b.reach;
    if (d === 0) tip = true;
    bands[d < 0.2 ? 0 : d < 0.8 ? 1 : 2].push(
      Math.atan2(p.z - b.center[2], p.x - b.center[0]),
    );
  }
  return tip && bands.every((angles) => coversCircle(angles, Math.PI / 2));
}

/** Measure the reduced mesh independently. Look through the shaft midpoint
 * to the remaining rim, or its broad bevel when only one tip vertex remains.
 * The rib span excludes the wide rear mounting flange. The original support
 * ray and the ordinary paired-barrel tolerances still decide the fit. */
function boardShaft({ mesh, gun, faces, points }: IGun) {
  const x = new Vector3(1, 0, 0),
    y = new Vector3(0, 1, 0),
    z = new Vector3(0, 0, 1);
  const end = gun.hi[1];
  const shaft = new Box3(),
    rim = new Box3();
  for (const p of points) {
    if (end - p.y < 0.8 * gun.reach) shaft.expandByPoint(p);
    if (p.y === end) rim.expandByPoint(p);
  }
  const { x: width, z: height } = shaft.getSize(new Vector3());
  const depth = rim.min.equals(rim.max) ? 0.05 * gun.reach : 0;
  const middle = section(faces, y, end - 0.5 * gun.reach, x, z);
  const lip = depth
    ? section(faces, y, end - depth, x, z)
    : {
        ...rim.getCenter(new Vector3()),
        width: rim.max.x - rim.min.x,
        height: rim.max.z - rim.min.z,
      };
  if (
    !middle ||
    !lip ||
    lip.width < 0.2 * gun.width ||
    lip.height < 0.4 * gun.height
  )
    return;
  const center = new Vector3(middle.x, end - 0.5 * gun.reach, middle.z);
  const tip = new Vector3(lip.x, end - depth, lip.z);
  const forward = tip.clone().sub(center).normalize();
  const right = forward.clone().cross(z).normalize();
  const up = right.clone().cross(forward);
  tip.addScaledVector(forward, depth / forward.y);
  return seatedBarrel(
    mesh,
    gun,
    faces,
    { middle: center, forward, right, up, width, height },
    tip,
  );
}

export function confirmedQuadGaussBank(
  studio: Body,
  board: Body,
  pairs: ReadonlyMap<IRemoval, IRemoval>,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): ReadonlyMap<IRemoval, IBarrelAxis> | undefined {
  if (
    !geometry.rigid ||
    geometry.configuration !== C.QUAD ||
    status.issues ||
    status.disagreement
  )
    return;
  const side = L.RIGHT_TORSO;
  const weapons = status.weapons.filter((w) => w.location === side);
  if (
    weapons.length !== 4 ||
    weapons.some((w) => w.isRearMounted !== false || w.style !== 'gauss.ap.s1')
  )
    return;
  const bank = [...pairs].filter(([b]) => b.location === side);
  if (
    bank.length !== 4 ||
    bank.some(
      ([b, s]) =>
        b.kind !== 'shell' ||
        b.rear ||
        !s.axis ||
        b.twin ||
        s.twin ||
        !pairedEnvelope(b, s),
    )
  )
    return;
  const high = inspect(studio),
    low = inspect(board);
  const axes = new Map<IRemoval, IBarrelAxis>();
  for (const [b, s] of bank) {
    const a = high(s),
      other = low(b);
    if (!a || !other || !sameGun(a, other)) return;
    const measured = boardShaft(other);
    const axis = measured && pairedBarrel({ ...b, axis: measured }, s);
    if (!axis) return;
    axes.set(b, axis);
  }
  return axes;
}
