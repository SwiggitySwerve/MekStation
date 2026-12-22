/**
 * Corroborate a stepped row of three heavy guns. The linked controller
 * has no fourth muzzle, so it must never count as another removal.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IBarrelAxis } from './barrelAxis';
import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { axialProfile } from './axialShell';
import { printedPart } from './printedInsert';
import { distance } from './seats';
import { stripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';

type Body = IStripResult['surfaces'];
type Profile = NonNullable<ReturnType<typeof axialProfile>>;

/** Each receiver crosses its immediate neighbors inside the same backing.
 * Only the measured bores can be reused independently, not the castings. */
function stack(
  body: Body,
  roots: readonly IRemoval[],
  axes: readonly IBarrelAxis[],
) {
  const mesh = stripMesh(body, G.Upper),
    contacts = new ShellContacts(mesh);
  const parts = roots.flatMap((r) => printedPart(mesh, r) ?? []);
  if (parts.length !== 3 || new Set(parts).size !== 3) return;
  const ids = parts.map((s) => s.id);
  const supports = contacts.neighbors(ids[0]).filter((id) => !ids.includes(id));
  if (!supports.length) return;
  const profiles: Profile[] = [];
  for (const [i, part] of parts.entries()) {
    const touching = contacts.neighbors(part.id);
    const required = [
      ...supports,
      ...ids.filter((_, j) => Math.abs(j - i) === 1),
    ];
    if (
      touching.length !== required.length ||
      required.some((id) => !touching.includes(id))
    )
      return;
    const profile = axialProfile(mesh, part, axes[i].frame);
    if (!profile) return;
    profiles.push(profile);
  }
  return profiles;
}

/** Decimation can flatten the vertical arcs between touching barrels.
 * Require the same two ends, shaft width and centerline through four
 * transverse sections, including the exposed nose and the armor end. */
function corroborates(a: Profile, b: Profile, axis: IBarrelAxis) {
  const size = axis.width,
    { frame } = axis;
  const forward = new Vector3(...frame.forward),
    up = new Vector3(...frame.up);
  const origin = new Vector3(...frame.origin);
  const x = forward.clone().cross(up).dot(origin),
    z = up.dot(origin);
  if (
    Math.abs(a.end - b.end) > size * 0.05 ||
    Math.abs(a.start - b.start) > size * 0.05 ||
    b.s.triangles.length >= a.s.triangles.length
  )
    return false;
  for (const t of [0.14, 0.32, 0.55, 0.8]) {
    const depth = a.end - axis.reach * t;
    const at = (p: Profile) => p.at((depth - p.start) / (p.end - p.start));
    const hi = at(a),
      lo = at(b);
    if (
      !hi ||
      !lo ||
      Math.hypot(hi.x - x, hi.z - z) > size * 0.03 ||
      Math.hypot(lo.x - x, lo.z - z) > size * 0.11 ||
      Math.abs(hi.width - lo.width) > size * 0.16 ||
      lo.height < hi.height * 0.6 ||
      lo.height > hi.height * 1.1
    )
      return false;
  }
  return true;
}

export function pairedStackedGuns(
  studio: Body,
  board: Body,
  pairs: ReadonlyMap<IRemoval, IRemoval>,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): ReadonlyMap<IRemoval, { studio: IRemoval; board: IRemoval }> | undefined {
  if (geometry.rigid || geometry.configuration !== C.BIPED || status.issues)
    return;
  const sides = [L.LEFT_TORSO, L.RIGHT_TORSO].filter((location) => {
    const rows = status.weapons.filter((w) => w.location === location);
    return (
      rows.length === 4 &&
      rows.every((w) => w.isRearMounted === false) &&
      rows.slice(0, 3).every((w) => w.style === 'machine-gun.heavy.s1') &&
      rows[3].style === 'machine-gun.array.s2'
    );
  });
  if (sides.length !== 1) return;
  const rows = [...pairs]
    .filter(([r]) => r.location === sides[0])
    .sort((a, b) => b[1].center[2] - a[1].center[2]);
  if (
    rows.length !== 3 ||
    rows.some(
      ([lo, hi]) =>
        !hi.axis ||
        hi.rear ||
        lo.rear ||
        hi.openings ||
        lo.openings ||
        hi.stockPiece ||
        lo.stockPiece ||
        distance(lo.center, hi.center) > hi.axis.width * 0.06 ||
        (lo.axis &&
          distance(lo.axis.frame.forward, hi.axis.frame.forward) > 0.04),
    )
  )
    return;
  const axes = rows.map(([, r]) => r.axis!);
  const { width, frame } = axes[0],
    [x, y, z] = frame.origin;
  const pitch = (z - axes[2].frame.origin[2]) / 2;
  const step = (y - axes[2].frame.origin[1]) / 2;
  if (
    pitch < width ||
    pitch > width * 1.3 ||
    step < width * 0.35 ||
    step > width * 0.7 ||
    axes.some(
      (a, i) =>
        a.reach < width * 4 ||
        a.reach > width * 5 ||
        distance(a.frame.forward, frame.forward) > 0.01 ||
        distance(a.frame.origin, [x, y - i * step, z - i * pitch]) >
          width * 0.04 ||
        Math.abs(a.width - width) > width * 0.04 ||
        Math.abs(a.height - axes[0].height) > width * 0.04,
    )
  )
    return;
  const high = stack(
    studio,
    rows.map(([, hi]) => hi),
    axes,
  );
  const low = stack(
    board,
    rows.map(([lo]) => lo),
    axes,
  );
  if (!high || !low || axes.some((a, i) => !corroborates(high[i], low[i], a)))
    return;
  return new Map(
    rows.map(([lo, hi]) => [
      lo,
      {
        studio: { ...hi, stackedGun: true as const },
        board: { ...lo, stackedGun: true as const, axis: hi.axis },
      },
    ]),
  );
}
