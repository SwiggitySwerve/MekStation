/**
 * Single large laser fused to one side of the fist. A normal barrel has
 * backing around the collar. Here the wrist supports it on one side only.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IStripMesh } from './stripMesh';

import { barrelAxis } from './barrelAxis';
import { profile } from './stripArmBore';
import {
  clearTrimBox,
  frontFace,
  sliceHardware,
  supported,
  type ICandidate,
  type IProtrusion,
} from './stripCandidates';

function largeLaser(loadout: readonly IMiniatureMount[], arm: L) {
  const styles = loadout
    .filter((m) => m.location === arm && m.isRearMounted === false)
    .map(weaponModuleStyle)
    .filter((s) => !!s);
  if (styles.length !== 1) return;
  const { family, size } = parseStyle(styles[0]);
  return family === 'laser' && size === 3 ? styles[0] : undefined;
}

/** Require the same tip to run into a fist directly behind the cut.
 * The joint must widen upward for an underslung laser or inward for
 * an outboard one, while remaining clear of the center of the chassis. */
function onWrist(
  mesh: IStripMesh,
  p: IProtrusion,
  height: number,
  under: boolean,
) {
  const pitch = height / 80;
  const eligible = new Uint8Array(mesh.shells.length);
  eligible[p.shell] = 1;
  const wrist = sliceHardware(mesh, p.lo[1] - 2 * pitch, 1, eligible).find(
    (q) =>
      !q.protected &&
      q.hi[1] === p.hi[1] &&
      q.lo[0] <= p.lo[0] &&
      q.hi[0] >= p.hi[0] &&
      q.lo[2] <= p.lo[2] &&
      q.hi[2] >= p.hi[2],
  );
  if (!wrist || wrist.lo[0] * wrist.hi[0] <= 0) return;
  const inward = p.lo[0] > 0 ? p.lo[0] - wrist.lo[0] : wrist.hi[0] - p.hi[0];
  const above = wrist.hi[2] - p.hi[2];
  const width = p.hi[0] - p.lo[0];
  if (
    !(under
      ? above > 0.8 * width && inward < 0.25 * width
      : inward > 0.65 * width && above < 0.25 * width)
  )
    return;
  // The physical junction replaces the ordinary two-sided shoulder test.
  // Independently require a measured straight shaft and a recessed face.
  const gun = supported(mesh, p, 1, height, true);
  if (!gun) return;
  const axis = barrelAxis(mesh, gun, 1);
  if (!axis) return;
  const [x, , z] = axis.frame.origin;
  if (frontFace(mesh, undefined, x, z, 1).shell !== gun.shell) return;
  const { center, rim } = profile(mesh, gun, axis);
  if (
    !(center > 0.05 && center < 0.35) ||
    rim.filter((d) => d < center - 0.04).length < (under ? 8 : 6)
  )
    return;
  return gun;
}

type Accepts = (p: Pick<IProtrusion, 'lo' | 'hi'>) => boolean;

/** A tall, armored laser exceeds the normal shaft diameter limit. Only
 * consider a single independently exposed housing at the very front of
 * the shared shell. Wait until the adjacent fingers clear the trim box. */
function outerHousing(
  mesh: IStripMesh,
  shell: number,
  height: number,
  accepts: Accepts,
) {
  const eligible = new Uint8Array(mesh.shells.length);
  eligible[shell] = 1;
  const tip = mesh.shells[shell].hi[1],
    pitch = height / 80;
  const start = Math.floor(tip / pitch) - 14;
  for (let i = start; i * pitch < tip - height * 0.11; i++) {
    const layer = sliceHardware(mesh, (i + 0.01) * pitch, 1, eligible);
    const pieces = layer.filter((p) => accepts(p) && p.hi[1] > tip - pitch);
    if (pieces.length !== 1) return;
    const [p] = pieces;
    const w = p.ring.hi[0] - p.ring.lo[0],
      h = p.ring.hi[2] - p.ring.lo[2];
    if (
      p.protected ||
      p.hi[1] !== tip ||
      p.crossings < 3 ||
      w < 0.07 * height ||
      w > 0.12 * height ||
      h < 1.35 * w ||
      h > 1.8 * w ||
      p.hi[1] - p.lo[1] < 1.15 * w ||
      p.hi[1] - p.lo[1] > 1.8 * w
    )
      continue;
    if (!clearTrimBox(p, layer)) continue;
    return onWrist(mesh, { ...p, kind: 'trim' }, height, false);
  }
}

/** Called for an empty forward arm search only. A compact underslung
 * barrel also requires matching weapons and mirrored evidence on both arms. */
export function fusedArmLaser(
  mesh: IStripMesh,
  fused: readonly IProtrusion[],
  height: number,
  loadout: readonly IMiniatureMount[],
  location: L,
  accepts: Accepts,
): ICandidate | undefined {
  const style = largeLaser(loadout, location);
  if (!style) return;
  const carriers = mesh.shells.filter(
    (s) =>
      s.lo[0] < -height * 0.2 &&
      s.hi[0] > height * 0.2 &&
      s.hi[1] > height * 0.28,
  );
  if (carriers.length !== 1) return;
  const [carrier] = carriers;
  const barrels = fused.filter((p) => !p.openings);
  const a = barrels.find(accepts);
  if (!a) return outerHousing(mesh, carrier.id, height, accepts);
  const peer = location === L.LEFT_ARM ? L.RIGHT_ARM : L.LEFT_ARM;
  if (
    barrels.length !== 2 ||
    largeLaser(loadout, peer) !== style ||
    barrels.some(
      (p) => p.shell !== carrier.id || p.hi[1] < carrier.hi[1] - height / 80,
    )
  )
    return;
  const b = barrels.find((p) => !accepts(p));
  if (
    !b ||
    a.lo[0] * b.hi[0] >= 0 ||
    Math.abs(a.lo[0] + b.hi[0]) > height * 0.025 ||
    Math.abs(a.hi[0] + b.lo[0]) > height * 0.025 ||
    Math.abs(a.lo[2] - b.lo[2]) > height * 0.01 ||
    Math.abs(a.hi[2] - b.hi[2]) > height * 0.01 ||
    !onWrist(mesh, b, height, true)
  )
    return;
  return onWrist(mesh, a, height, true);
}
