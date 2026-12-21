/**
 * Independent upper and lower sockets can have the same pitch and different
 * depths. Confirm the original mount, arm and scale on all four copies.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IBarrelAxis } from './barrelAxis';
import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import {
  batteryArms,
  frontArmPair,
  supportedArmRoots,
  type IArmStrips,
} from './armBatteryProof';
import { barrelAxesAgree } from './barrels';
import { sleeve } from './lightCannons';
import { offsetBarrel, offsetContact } from './offsetBarrel';
import { pairedRemovals } from './registration';
import { galleryBounds, stripMesh, type IStripMesh } from './stripMesh';
import {
  attachedOnlyTo,
  shellWitness,
  witnessedShell,
} from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

function observed(
  mesh: IStripMesh,
  bare: IStripMesh,
  root: IRemoval,
  height: number,
  upper: boolean,
  studio: boolean,
) {
  const c = sleeve(mesh, root, height);
  if (c?.support === undefined || root.capTriangles) return;
  const shell = mesh.shells[c.shell];
  if (
    witnessedShell(bare, shellWitness(shell)) ||
    !attachedOnlyTo(mesh, shell, [c.support])
  )
    return;
  const support = mesh.shells[c.support];
  if (!witnessedShell(bare, shellWitness(support))) return;
  const fit = offsetBarrel(mesh, c, upper, studio);
  if (fit) return { ...fit, c, support, mesh };
}
type Bore = NonNullable<ReturnType<typeof observed>>;

function armBores(
  strip: IStripResult,
  surfaces: IStripResult['surfaces'],
  studio: boolean,
) {
  const roots = supportedArmRoots(strip, [2, 2]);
  if (!roots) return;
  const mesh = stripMesh(surfaces, G.Upper),
    bare = stripMesh(strip.surfaces, G.Upper),
    contacts = new ShellContacts(mesh);
  const { height } = galleryBounds(surfaces);
  const bores = new Map<IRemoval, Bore>();
  for (const location of batteryArms) {
    const [a, b] = roots
      .filter((r) => r.location === location)
      .sort((p, q) => p.center[2] - q.center[2]);
    if (
      a.center[1] >= 0 ||
      b.center[1] <= 0 ||
      b.center[2] - a.center[2] < 1.5 * a.height
    )
      return;
    const low = observed(mesh, bare, a, height, false, studio);
    const high = low && observed(mesh, bare, b, height, true, studio);
    if (
      !low ||
      !high ||
      low.support === high.support ||
      !contacts.neighbors(high.support.id).includes(low.support.id)
    )
      return;
    const v = new Vector3(...low.axis.frame.forward);
    if (
      v.distanceTo(new Vector3(...high.axis.frame.forward)) >
      (studio ? 0.004 : 0.04)
    )
      return;
    bores.set(a, low);
    bores.set(b, high);
  }
  return bores;
}

export function pairedOffsetBarrels(
  base: IArmStrips,
  {
    geometry,
    status,
    studio,
    board,
  }: {
    geometry: IGalleryGeometry;
    status: ReturnType<typeof rosterStatus>;
    studio: IStripResult['surfaces'];
    board: IStripResult['surfaces'];
  },
):
  | (IArmStrips & { boardAxes: ReadonlyMap<IRemoval, IBarrelAxis> })
  | undefined {
  const pair = frontArmPair(status);
  if (
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    pair?.[0] !== 'ppc.plasma.s2' ||
    pair[1] !== 'flamer.er.s1'
  )
    return;
  const high = armBores(base.high, studio, true);
  const low = high && armBores(base.low, board, false);
  if (!high || !low) return;
  const matches = pairedRemovals([...high.keys()], [...low.keys()]);
  if (matches.size !== 4) return;
  const boardAxes = new Map<IRemoval, IBarrelAxis>();
  let scale: number | undefined;
  for (const [b, s] of matches) {
    const h = high.get(s)!,
      l = low.get(b)!;
    const ratio = l.support.hi[2] / h.support.hi[2];
    scale ??= ratio;
    if (
      Math.abs(scale - 1) > 0.01 ||
      Math.abs(scale - ratio) > 0.0001 ||
      Math.abs(l.support.lo[2] - h.support.lo[2] * scale) > 0.001 * h.axis.width
    )
      return;
    const aligned = offsetContact(l.mesh, l.c, l.faces, h.axis, scale);
    if (!aligned || !barrelAxesAgree(aligned, l.axis)) return;
    boardAxes.set(b, aligned);
  }
  const removals = base.high.removals.map((r) => {
    const bore = high.get(r);
    return bore ? { ...r, axis: bore.axis } : r;
  });
  return { high: { ...base.high, removals }, low: base.low, boardAxes };
}
