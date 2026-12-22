/**
 * Recheck a fused center laser where simplification has widened its collar.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import {
  barrelAxis,
  barrelFaces,
  seatedBarrel,
  type IBarrelAxis,
} from './barrelAxis';
import { pairedBarrel } from './barrels';
import { jumpBase } from './jumpBase';
import { clearTrimBox, sliceHardware, supported } from './stripCandidates';
import { galleryBounds, stripMesh } from './stripMesh';

/** The reduced collar can bias the first shaft samples. Measure the outer
 * two thirds independently, then trace that bore back to the actual cut.
 * The same original faces must span both sections, with no detached tip. */
export function confirmedJumpLaser(
  source: IStripResult['surfaces'],
  board: IRemoval,
  studio: IRemoval,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): IBarrelAxis | undefined {
  const [weapon] = status.weapons;
  if (
    !geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    status.issues ||
    status.requested !== 1 ||
    status.weapons.length !== 1 ||
    weapon.location !== L.CENTER_TORSO ||
    weapon.isRearMounted ||
    weapon.style !== 'laser.s2' ||
    !board.reach ||
    [board, studio].some(
      (r) =>
        r.kind !== 'trim' ||
        r.location !== L.CENTER_TORSO ||
        r.rear ||
        !r.axis ||
        !r.capTriangles ||
        r.stockPiece ||
        r.openings ||
        r.twin,
    )
  )
    return;
  const mesh = stripMesh(source, G.Lower);
  if (!jumpBase(mesh)) return;
  const { height } = galleryBounds(source);
  const [x, y, z] = board.center;
  const at = (depth: number) => {
    const layer = sliceHardware(mesh, depth, 1, new Uint8Array([1]));
    const parts = layer.filter(
      ({ lo, hi }) => lo[0] <= x && x <= hi[0] && lo[2] <= z && z <= hi[2],
    );
    const [part] = parts;
    if (parts.length !== 1 || part.protected || !clearTrimBox(part, layer))
      return;
    return supported(mesh, { ...part, kind: 'trim' }, 1, height);
  };
  const base = at(y);
  if (
    !base ||
    base.reach !== board.reach ||
    base.width !== board.width ||
    base.height !== board.height ||
    base.center.some((n, i) => n !== board.center[i])
  )
    return;
  const shaft = at(y + board.reach / 3);
  if (!shaft || shaft.hi[1] !== base.hi[1]) return;
  const faces = barrelFaces(mesh, base, 1);
  if (
    faces.length !== board.removedTriangles ||
    barrelFaces(mesh, shaft, 1).length !== faces.length
  )
    return;
  const measured = barrelAxis(mesh, shaft, 1);
  if (!measured) return;
  const { width, height: span, frame } = measured;
  const tip = new Vector3(...frame.origin);
  const forward = new Vector3(...frame.forward);
  const up = new Vector3(...frame.up);
  const axis = seatedBarrel(
    mesh,
    base,
    faces,
    {
      width,
      height: span,
      forward,
      up,
      right: forward.clone().cross(up),
      middle: tip.clone().addScaledVector(forward, -measured.reach / 2),
    },
    tip,
  );
  if (axis) return pairedBarrel({ ...board, axis }, studio);
}
