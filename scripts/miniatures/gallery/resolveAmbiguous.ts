/**
 * A measured muzzle may share a search window with a row of fingers or
 * an instrument probe. Keep every ambiguous part unless the complete
 * non-weapon assembly can be accounted for independently of its paint.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { isArmLocation } from '@/types/construction/mechConfigHelpers';

import type { ICandidate } from './stripCandidates';
import type { IStripMesh } from './stripMesh';

import { crosses } from '../mounts/checks';
import { barrelAxis, barrelSupport } from './barrelAxis';
import { articulatedClaw } from './stripClaw';
import { nestedTubes } from './stripComposite';
import { attachedOnlyTo, shellTree, span, tip } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

/** A pair of simplified fingers or the full row. Each segment must sit
 * on its own short joint and touch a second knuckle curling over its end. */
function fingerRow(
  mesh: IStripMesh,
  gun: ICandidate,
  fingers: readonly ICandidate[],
  sign: number,
): boolean {
  const size = Math.min(gun.width, gun.height);
  if (
    fingers.length < 2 ||
    fingers.length > 4 ||
    gun.reach < 2 * size ||
    new Set(fingers.map((f) => f.support)).size !== fingers.length ||
    !attachedOnlyTo(mesh, mesh.shells[gun.shell], [gun.support!])
  )
    return false;
  const row = [...fingers].sort((a, b) => a.center[0] - b.center[0]);
  return row.every((f, i) => {
    const part = mesh.shells[f.shell];
    const joint = mesh.shells[f.support!];
    const spacing = i ? f.center[0] - row[i - 1].center[0] : f.width;
    const tolerance = f.width * 0.15;
    if (
      f.support === gun.support ||
      Math.max(f.width, f.height) > size * 0.7 ||
      Math.abs(spacing - f.width) > tolerance ||
      Math.abs(f.width - row[0].width) > tolerance ||
      Math.abs(f.height - row[0].height) > tolerance ||
      Math.abs(f.reach - row[0].reach) > tolerance ||
      Math.abs(f.center[1] - row[0].center[1]) > tolerance ||
      Math.abs(f.center[2] - row[0].center[2]) > tolerance ||
      -tip(part, -sign) <= tip(mesh.shells[gun.shell], sign) ||
      span(joint, 0) > f.width ||
      span(joint, 1) > f.height
    )
      return false;
    const tree = shellTree(mesh, f.shell);
    return (
      crosses(tree, shellTree(mesh, joint.id)) &&
      mesh.shells.some(
        (s) =>
          s.id !== f.shell &&
          s.id !== joint.id &&
          s.lo[0] <= f.center[0] &&
          s.hi[0] >= f.center[0] &&
          s.lo[2] > f.center[2] &&
          s.lo[2] < f.hi[2] &&
          s.hi[2] > f.hi[2] + f.height &&
          tip(s, sign) > tip(part, sign) &&
          crosses(tree, shellTree(mesh, s.id)),
      )
    );
  });
}

/** An underslung gun can touch the wrist and forearm as well as its
 * long housing. The curled knuckles above it must each bend back onto
 * a different joint of one intact palm, never the gun or its housing. */
function underFist(
  mesh: IStripMesh,
  gun: ICandidate,
  fingers: readonly ICandidate[],
): boolean {
  const size = Math.max(gun.width, gun.height);
  const housing = mesh.shells[gun.support!];
  if (
    fingers.length < 3 ||
    new Set(fingers.map((f) => f.support)).size !== fingers.length ||
    gun.reach < 2 * size ||
    span(housing, 1) < 3 * gun.reach ||
    ![0, 2].every((i) => housing.lo[i] < gun.lo[i] && housing.hi[i] > gun.hi[i])
  )
    return false;
  const row = [...fingers].sort((a, b) => a.center[0] - b.center[0]);
  const contacts = new ShellContacts(mesh);
  const links = contacts.neighbors(gun.shell);
  if (
    links.length !== 3 ||
    !links.includes(housing.id) ||
    row[0].center[0] >= gun.center[0] ||
    row[row.length - 1].center[0] <= gun.center[0] ||
    !row.every(
      (finger, i) =>
        finger.lo[2] > gun.center[2] &&
        finger.hi[1] > gun.hi[1] &&
        finger.lo[1] < gun.hi[1] &&
        finger.reach < gun.reach / 2 &&
        contacts.neighbors(finger.shell).includes(finger.support!) &&
        (!i || contacts.neighbors(finger.shell).includes(row[i - 1].shell)),
    )
  )
    return false;
  const palms = contacts
    .neighbors(housing.id)
    .filter(
      (id) =>
        id !== gun.shell &&
        !links.includes(id) &&
        mesh.shells[id].lo[2] > gun.hi[2] &&
        mesh.shells[id].hi[1] < gun.hi[1] &&
        links.every((link) => contacts.neighbors(id).includes(link)) &&
        row.every((f) => contacts.neighbors(id).includes(f.support!)),
    );
  return palms.length === 1;
}

/** Measure the entire distal third, including long triangle edges crossing
 * its base. A needle must be narrow and off the centerline in both axes. */
function offsetProbe(
  mesh: IStripMesh,
  probe: ICandidate,
  sign: number,
): boolean {
  const shell = mesh.shells[probe.shell];
  const start = tip(shell, sign) - probe.reach / 3;
  const bounds = new Box3();
  const a = new Vector3(),
    b = new Vector3();
  for (const face of shell.triangles) {
    for (let i = 0; i < 3; i++) {
      a.fromArray(mesh.positions, 3 * mesh.indices[3 * face + i]);
      b.fromArray(mesh.positions, 3 * mesh.indices[3 * face + ((i + 1) % 3)]);
      const da = sign * a.y - start,
        db = sign * b.y - start;
      if (da >= 0) bounds.expandByPoint(a);
      if (da > 0 !== db > 0) bounds.expandByPoint(a.lerp(b, da / (da - db)));
    }
  }
  return (
    !bounds.isEmpty() &&
    [0, 2].every((i) => {
      const w = span(shell, i),
        center = probe.center[i];
      const low = bounds.min.getComponent(i),
        high = bounds.max.getComponent(i);
      return (
        high - low < w * 0.2 && Math.max(low - center, center - high) > w * 0.08
      );
    })
  );
}

/** The actual gun is a deep, independently seated plug. Its upper housing
 * and the lower probe's entire projection must lie apart in both Y and Z. */
function separateProbe(
  mesh: IStripMesh,
  gun: ICandidate,
  other: ICandidate,
  sign: number,
): boolean {
  const barrel = mesh.shells[gun.shell];
  const housing = mesh.shells[gun.support!];
  const probe = mesh.shells[other.shell];
  return (
    gun.support !== other.support &&
    gun.reach < Math.min(gun.width, gun.height) * 0.25 &&
    span(barrel, 1) > 3 * Math.max(gun.width, gun.height) &&
    [0, 2].every(
      (i) => housing.lo[i] < gun.lo[i] && housing.hi[i] > gun.hi[i],
    ) &&
    probe.hi[2] < housing.lo[2] &&
    -tip(probe, -sign) > Math.max(tip(barrel, sign), tip(housing, sign)) &&
    offsetProbe(mesh, other, sign) &&
    attachedOnlyTo(mesh, probe, [other.support!])
  );
}

/** Only for a single requested non-launcher. Never choose by reach or
 * resolve a contested trim. A flat-ended shaft can still be a second gun. */
export function resolveAmbiguous(
  mesh: IStripMesh,
  candidates: readonly ICandidate[],
  location: L,
  sign: number,
): ICandidate | undefined {
  if (
    candidates.length < 2 ||
    candidates.length > 5 ||
    candidates.some(
      (c) =>
        c.kind !== 'shell' ||
        c.support === undefined ||
        c.openings ||
        c.insert !== undefined ||
        c.fittings?.length,
    )
  )
    return;
  const measured = candidates.filter((c) => barrelAxis(mesh, c, sign));
  if (measured.length !== 1) return;
  const gun = measured[0];
  const others = candidates.filter((c) => c !== gun);
  if (
    nestedTubes(mesh, gun, sign).length ||
    others.some((c) => barrelSupport(mesh, c, sign))
  )
    return;
  if (isArmLocation(location)) {
    if (fingerRow(mesh, gun, others, sign)) return gun;
    if (sign === 1 && articulatedClaw(mesh, gun, others)) return gun;
    if (sign === 1 && underFist(mesh, gun, others)) return gun;
  } else if (
    (location === L.LEFT_TORSO || location === L.RIGHT_TORSO) &&
    others.length === 1 &&
    separateProbe(mesh, gun, others[0], sign)
  )
    return gun;
}
