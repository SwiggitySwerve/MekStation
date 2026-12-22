/**
 * A long gun running just above two short lasers can graze their brace.
 * Recheck the transverse shaft, both collars and the actual stock order.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { ICandidate } from './stripCandidates';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import {
  batteryArms,
  confirmedArmStrips,
  type IArmStrips,
} from './armBatteryProof';
import {
  barrelFaces,
  seatedBarrel,
  section,
  type IBarrelAxis,
} from './barrelAxis';
import { transverseCandidate } from './hangingBarrel';
import { printedPart } from './printedInsert';
import { removeCandidate } from './strip';
import { profile } from './stripArmBore';
import { removalShortfall } from './stripCandidates';
import {
  galleryBounds,
  stripMesh,
  StripEdits,
  type IStripMesh,
} from './stripMesh';
import { span } from './stripShellGeometry';

function recessed(mesh: IStripMesh, gun: ICandidate, axis: IBarrelAxis) {
  const bore = profile(mesh, gun, axis);
  return (
    bore.center > 0.05 &&
    bore.center < 0.4 &&
    bore.rim.filter((d) => d < bore.center - 0.02).length >= 6
  );
}

/** Decimation leaves only part of the other lip. Derive the board axis
 * from the exposed shaft, check the centered recess and three transverse
 * sections, then require the same support ray and the studio comparison. */
function support(mesh: IStripMesh, gun: ICandidate): IBarrelAxis | undefined {
  const faces = barrelFaces(mesh, gun, 1);
  const { lo, hi } = gun;
  const a = new Vector3(gun.center[0], (lo[1] + hi[1]) / 2, gun.center[2]);
  const y = lo[1] + 0.8 * (hi[1] - lo[1]);
  const b = section(
    faces,
    new Vector3(0, 1, 0),
    y,
    new Vector3(1, 0, 0),
    new Vector3(0, 0, 1),
  );
  if (!b) return;
  const forward = new Vector3(b.x, y, b.z).sub(a).normalize();
  if (forward.y < 0.95) return;
  const up = new Vector3(0, 0, 1).projectOnPlane(forward).normalize();
  const right = forward.clone().cross(up);
  let end = -Infinity;
  for (const face of faces)
    for (const p of face) end = Math.max(end, p.dot(forward));
  const tip = a.clone().addScaledVector(forward, end - forward.dot(a));
  const cut = (fraction: number) =>
    section(faces, forward, end - gun.reach * fraction, right, up);
  const main = cut(0.5);
  if (!main) return;
  const { width, height } = main;
  for (const s of [main, cut(0.1), cut(0.8)]) {
    if (
      !s ||
      Math.hypot(s.x - right.dot(tip), s.z - up.dot(tip)) > width * 0.05 ||
      Math.max(Math.abs(s.width - width), Math.abs(s.height - height)) >
        width * 0.1
    )
      return;
  }
  const shaft = { middle: a, forward, up, right, width, height };
  const axis = seatedBarrel(mesh, gun, faces, shaft, tip);
  if (axis && recessed(mesh, gun, axis)) return axis;
}

/** Match the already-removed gun by both dimensions and its full forward
 * extent before relying on triangles from the unmodified board mesh. */
function confirmOther(source: IStripResult['surfaces'], root: IRemoval) {
  const mesh = stripMesh(source, G.Upper);
  const part = printedPart(mesh, root);
  if (!part || part.triangles.some((t) => mesh.protectedFaces.has(t))) return;
  const gun = transverseCandidate(mesh, part, galleryBounds(source).height);
  if (gun) return support(mesh, gun);
}

function restore(
  strip: IStripResult,
  location: L,
  board?: IStripResult['surfaces'],
): IStripResult | undefined {
  const { removals, surfaces } = strip;
  const warning = removalShortfall({ location, rear: false }, 2, 3);
  const own = removals.filter((r) => r.location === location);
  const other = removals.filter(
    (r) => batteryArms.includes(r.location) && r.location !== location,
  );
  const long = other.filter(
    (r) => r.reach && r.reach > 2 * Math.min(r.width, r.height),
  );
  const lasers = [...own, ...other.filter((r) => !long.includes(r))];
  if (
    !strip.warnings.includes(warning) ||
    own.length !== 2 ||
    other.length !== 3 ||
    long.length !== 1 ||
    [...own, ...other].some(
      (r) => r.kind !== 'shell' || r.openings || r.rear,
    ) ||
    lasers.some((r) => !r.axis || r.axis.reach > r.axis.width / 2)
  )
    return;
  const [peer] = long;
  if (!board && !peer.axis) return;
  const supportAxis =
    board && !peer.axis && !peer.supportAxis
      ? confirmOther(board, peer)
      : undefined;
  const { height } = galleryBounds(surfaces);
  const mesh = stripMesh(surfaces, G.Upper);
  const sign = location === L.LEFT_ARM ? -1 : 1;
  const candidates = mesh.shells.flatMap((s) => {
    if (
      s.lo[1] <= 0 ||
      sign * (sign < 0 ? s.hi[0] : s.lo[0]) < height * 0.2 ||
      span(s, 1) < 3 * Math.max(span(s, 0), span(s, 2)) ||
      s.triangles.some((t) => mesh.protectedFaces.has(t))
    )
      return [];
    const candidate = transverseCandidate(mesh, s, height);
    return candidate &&
      candidate.support !== undefined &&
      candidate.reach > 2 * Math.max(candidate.width, candidate.height)
      ? [candidate]
      : [];
  });
  if (candidates.length !== 1) return;
  const [gun] = candidates;
  const edits = new StripEdits(mesh);
  const cannon = removeCandidate(
    mesh,
    edits,
    { location, rear: false, count: 3, openings: 0, mortar: false },
    gun,
    height,
  );
  if (!cannon?.axis || !recessed(mesh, gun, cannon.axis)) return;
  for (const main of [cannon, peer]) {
    const axis = main.axis ?? main.supportAxis ?? supportAxis;
    if (!axis) return;
    const [x, , z] = axis.frame.origin;
    const row = lasers.filter((r) => r.location === main.location);
    if (
      row.length !== 2 ||
      row.some((r) => r.center[2] + r.height >= z) ||
      (row[0].center[0] - x) * (row[1].center[0] - x) >= 0
    )
      return;
  }
  const ordered = removals.map((r) =>
    r !== peer
      ? r
      : {
          ...r,
          ...(supportAxis ? { supportAxis } : {}),
          stockSocketOrder: 1 as const,
        },
  );
  return {
    surfaces: edits.apply(surfaces),
    removals: [...ordered, { ...cannon, stockSocketOrder: 1 }],
    warnings: strip.warnings.filter((w) => w !== warning),
  };
}

export function pairedArmCannon(
  base: IArmStrips,
  board: IStripResult['surfaces'],
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): IArmStrips | undefined {
  if (geometry.rigid || geometry.configuration !== C.BIPED || status.issues)
    return;
  for (const arm of batteryArms) {
    const guns = status.weapons.filter((w) => w.location === arm);
    if (
      guns.some((w) => w.isRearMounted) ||
      guns.map((w) => w.style).join('/') !==
        'autocannon.lb-x.s2.r10/laser.s2/laser.s2'
    )
      return;
  }
  for (const location of batteryArms) {
    const high = restore(base.high, location);
    const low = high && restore(base.low, location, board);
    if (high && low) return confirmedArmStrips(high, low, [3, 3]);
  }
}
